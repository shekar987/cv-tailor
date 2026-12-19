import type { ReactNode } from "react";

export default function ApplicationsBar({phone, stageTabsEl, searchEl, filterEls, exportBtn, cleanupBtn}: {
  phone: boolean; stageTabsEl: ReactNode; searchEl: ReactNode; filterEls: ReactNode; exportBtn: ReactNode; cleanupBtn: ReactNode;
}) {
  return phone ? (
    <div className="appsBar appsBar--phone" data-apps-bar="phone">
      <div className="appsTools">{searchEl}</div>
      {stageTabsEl}
      <div className="appsTools appsTools--more">
        {filterEls}
        {exportBtn}
        {cleanupBtn}
      </div>
    </div>
  ) : (
    <div className="appsBar" data-apps-bar="wide">
      {stageTabsEl}
      <div className="appsTools">
        {searchEl}
        {filterEls}
      </div>
    </div>
  );
}
