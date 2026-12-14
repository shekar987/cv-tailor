"""Which CV file a job uploads.

The website stores ``<first>_<last>_<Company>_CV.pdf`` and
``<first>_<last>_<Company>_CoverLetter.pdf`` for the job in private
storage. The worker asks the artifact signer (the same edge function that
signs screenshot uploads) for a short-lived download of those files.

When the job has no file of its own, the master CV on this PC is used and
the caller logs the fallback. A missing master CV leaves the form field
for the user.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Optional

FALLBACK_MESSAGE = "No tailored CV for this job — uploaded the master CV instead."


@dataclass
class CvChoice:
    cv_path: Optional[Path] = None
    letter_path: Optional[Path] = None
    fallback: Optional[str] = None


def choose_cv_file(
    job_cv: Optional[Path],
    master_cv: Optional[Path],
    letter: Optional[Path] = None,
) -> CvChoice:
    """The job's own CV wins. Otherwise the master CV, with a fallback note."""
    if job_cv is not None and job_cv.is_file():
        letter_path = letter if letter is not None and letter.is_file() else None
        return CvChoice(cv_path=job_cv, letter_path=letter_path)
    if master_cv is not None and master_cv.is_file():
        return CvChoice(cv_path=master_cv, fallback=FALLBACK_MESSAGE)
    return CvChoice()


def pick_named(files: list[Path]) -> tuple[Optional[Path], Optional[Path]]:
    """The CV and cover letter in a folder. A timestamp prefix sorts oldest first,
    so the last name is the one just written."""
    cvs = sorted((p for p in files if p.name.endswith("_CV.pdf")), key=lambda p: p.name)
    letters = sorted((p for p in files if p.name.endswith("_CoverLetter.pdf")), key=lambda p: p.name)
    return (cvs[-1] if cvs else None, letters[-1] if letters else None)


def _safe_pdf_name(name: str) -> Optional[str]:
    if not name or "/" in name or "\\" in name or ".." in name:
        return None
    if Path(name).name != name:
        return None
    if not name.endswith(".pdf"):
        return None
    return name


def download_tailored_cvs(
    *,
    sign_url: str,
    device_token: str,
    job_id: str,
    dest: Path,
    http,
) -> tuple[Optional[Path], Optional[Path]]:
    """Download the job's PDFs via the artifact signer. Any failure is 'no file'."""
    if not sign_url or http is None:
        return None, None
    try:
        resp = http.post(
            sign_url,
            json={"device_token": device_token, "job_id": job_id, "action": "download_cvs"},
        )
    except Exception:
        return None, None
    if getattr(resp, "status_code", 500) >= 400:
        return None, None
    try:
        body = resp.json() if getattr(resp, "content", b"") else {}
    except Exception:
        return None, None
    saved: list[Path] = []
    dest.mkdir(parents=True, exist_ok=True)
    for item in body.get("files") or []:
        if not isinstance(item, dict):
            continue
        name = _safe_pdf_name(str(item.get("name") or ""))
        url = item.get("url") or ""
        if not name or not url:
            continue
        try:
            got = http.get(url)
        except Exception:
            continue
        if getattr(got, "status_code", 500) >= 400:
            continue
        path = dest / name
        path.write_bytes(got.content)
        saved.append(path)
    return pick_named(saved)


def resolve_job_cv(*, job_id: str, settings, http=None) -> CvChoice:
    """Local copy first, then a download, then the master CV."""
    folder = Path(settings.job_cv_dir) / job_id if getattr(settings, "job_cv_dir", "") else None
    job_cv: Optional[Path] = None
    letter: Optional[Path] = None
    if folder is not None and folder.is_dir():
        job_cv, letter = pick_named(list(folder.glob("*.pdf")))
    if job_cv is None and getattr(settings, "artifact_sign_url", "") and http is not None:
        dest = folder or (Path(settings.browser_profile_dir).parent / "cvs" / job_id)
        job_cv, letter = download_tailored_cvs(
            sign_url=settings.artifact_sign_url,
            device_token=settings.device_token,
            job_id=job_id,
            dest=dest,
            http=http,
        )
    master = Path(settings.master_cv_path) if getattr(settings, "master_cv_path", "") else None
    return choose_cv_file(job_cv, master, letter)
