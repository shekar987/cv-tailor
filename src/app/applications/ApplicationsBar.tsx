import type { ReactNode } from "react";

export default function ApplicationsBar({phone, stageTabsEl, searchEl, filterEls}: {
  phone: boolean; stageTabsEl: ReactNode; searchEl: ReactNode; filterEls: ReactNode;
}) {
  return phone ? (
    <div className="appsBar appsBar--phone" data-apps-bar="phone">
      <div className="appsTools">{searchEl}</div>
      {stageTabsEl}
      <div className="appsTools appsTools--more">
        {filterEls}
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
