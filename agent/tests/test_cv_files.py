"""AA-4: the worker uploads the job's own CV, or the master CV with a log."""

from __future__ import annotations

from pathlib import Path

from jobhuntz_agent.cv_files import (
    FALLBACK_MESSAGE,
    choose_cv_file,
    download_tailored_cvs,
    pick_named,
    resolve_job_cv,
)
from jobhuntz_agent.runner import ObserverRunner

from conftest import make_job, make_settings
from test_observer import plain_raw
from test_runner import FakeReportClient, FakeSession, FakeUploader, _ctx
from jobhuntz_agent.browser.observer import build_observation


def _write(path: Path, text: str = "pdf") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode())
    return path


def test_job_cv_is_chosen_over_the_master(tmp_path: Path):
    job_cv = _write(tmp_path / "Jane_Doe_Northwind_CV.pdf")
    letter = _write(tmp_path / "Jane_Doe_Northwind_CoverLetter.pdf")
    master = _write(tmp_path / "master.pdf")
    choice = choose_cv_file(job_cv, master, letter)
    assert choice.cv_path == job_cv
    assert choice.letter_path == letter
    assert choice.fallback is None


def test_missing_job_cv_falls_back_to_the_master_and_says_so(tmp_path: Path):
    master = _write(tmp_path / "master.pdf")
    choice = choose_cv_file(tmp_path / "missing_CV.pdf", master, None)
    assert choice.cv_path == master
    assert choice.letter_path is None
    assert choice.fallback == FALLBACK_MESSAGE


def test_nothing_on_disk_uploads_nothing(tmp_path: Path):
    choice = choose_cv_file(tmp_path / "missing_CV.pdf", tmp_path / "also-missing.pdf")
    assert choice.cv_path is None
    assert choice.fallback is None


def test_pick_named_takes_the_latest_pair(tmp_path: Path):
    older = _write(tmp_path / "1-Jane_Doe_Northwind_CV.pdf")
    newer = _write(tmp_path / "2-Jane_Doe_Northwind_CV.pdf")
    letter = _write(tmp_path / "2-Jane_Doe_Northwind_CoverLetter.pdf")
    cv, found_letter = pick_named([older, newer, letter, tmp_path / "notes.txt"])
    assert cv == newer
    assert found_letter == letter


class _Http:
    def __init__(self, files: list[dict]):
        self.files = files
        self.posts: list[dict] = []

    def post(self, url, json):
        self.posts.append({"url": url, "json": json})
        return _Resp(200, {"files": self.files})

    def get(self, url):
        name = url.rsplit("/", 1)[-1]
        return _Resp(200, body=f"bytes-{name}".encode())


class _Resp:
    def __init__(self, status_code: int, payload: dict | None = None, body: bytes = b""):
        self.status_code = status_code
        self._payload = payload or {}
        self.content = body or b"{}"

    def json(self):
        return self._payload


def test_download_saves_the_job_pdfs(tmp_path: Path):
    http = _Http([
        {"name": "Jane_Doe_Northwind_CV.pdf", "url": "https://files.example/Jane_Doe_Northwind_CV.pdf"},
        {"name": "Jane_Doe_Northwind_CoverLetter.pdf", "url": "https://files.example/Jane_Doe_Northwind_CoverLetter.pdf"},
        {"name": "../secret.pdf", "url": "https://files.example/secret.pdf"},
    ])
    cv, letter = download_tailored_cvs(
        sign_url="https://sign.example",
        device_token="jhd_test",
        job_id="job-1",
        dest=tmp_path / "job-1",
        http=http,
    )
    assert cv is not None and cv.name == "Jane_Doe_Northwind_CV.pdf"
    assert letter is not None and letter.name == "Jane_Doe_Northwind_CoverLetter.pdf"
    assert cv.read_bytes().startswith(b"bytes-")
    assert http.posts[0]["json"]["action"] == "download_cvs"
    assert not (tmp_path / "secret.pdf").exists()


def test_resolve_uses_the_local_job_cv_before_the_master(tmp_path: Path):
    job_dir = tmp_path / "cvs" / "job-1"
    _write(job_dir / "Jane_Doe_Northwind_CV.pdf")
    master = _write(tmp_path / "master.pdf")
    settings = make_settings(job_cv_dir=str(tmp_path / "cvs"), master_cv_path=str(master))
    choice = resolve_job_cv(job_id="job-1", settings=settings)
    assert choice.cv_path is not None
    assert choice.cv_path.name == "Jane_Doe_Northwind_CV.pdf"
    assert choice.fallback is None


def test_resolve_without_a_job_cv_logs_the_master_fallback(tmp_path: Path):
    master = _write(tmp_path / "master.pdf")
    settings = make_settings(master_cv_path=str(master), job_cv_dir=str(tmp_path / "empty"))
    choice = resolve_job_cv(job_id="job-9", settings=settings)
    assert choice.cv_path == master
    assert choice.fallback == FALLBACK_MESSAGE


def test_runner_logs_the_fallback_and_would_upload_the_master(tmp_path: Path):
    master = _write(tmp_path / "master.pdf")
    client = FakeReportClient()
    seen: dict = {}

    def locator(job, _ctx):
        from jobhuntz_agent.cv_files import CvChoice
        choice = CvChoice(cv_path=master, fallback=FALLBACK_MESSAGE)
        seen["job"] = job.id
        return choice

    runner = ObserverRunner(
        uploader=FakeUploader(),
        session_factory=lambda _s: FakeSession(),
        open_url=lambda *_a, **_k: None,
        click_apply=lambda *_a, **_k: False,
        observe=lambda _page: build_observation(plain_raw()),
        screenshot=lambda _page: b"png",
        cv_locator=locator,
    )
    result = runner.run(make_job(), _ctx(client))
    assert seen["job"]
    assert "cv_fallback" in client.steps()
    assert any(e["message"] == FALLBACK_MESSAGE for e in client.events)
    assert result.status == "dry_run_done"


def test_runner_logs_the_job_cv_when_it_has_one(tmp_path: Path):
    job_cv = _write(tmp_path / "Jane_Doe_Northwind_CV.pdf")
    client = FakeReportClient()

    def locator(_job, _ctx):
        from jobhuntz_agent.cv_files import CvChoice
        return CvChoice(cv_path=job_cv)

    runner = ObserverRunner(
        uploader=FakeUploader(),
        session_factory=lambda _s: FakeSession(),
        open_url=lambda *_a, **_k: None,
        click_apply=lambda *_a, **_k: False,
        observe=lambda _page: build_observation(plain_raw()),
        screenshot=lambda _page: b"png",
        cv_locator=locator,
    )
    runner.run(make_job(), _ctx(client, effective_mode="dry_run"))
    upload = next(e for e in client.events if e["step"] == "cv_upload")
    assert "Jane_Doe_Northwind_CV.pdf" in upload["message"]
    assert "cv_fallback" not in client.steps()
