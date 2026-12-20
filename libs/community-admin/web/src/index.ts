// Community Admin on the web: the owner's admin pages, and what the staff pages share with them: the settings save and
// the review of reports about messages, which stays open while Chat is off. The app loads `#community-admin/web/shell`
// at start, which registers the routes.
export { ReportDetailView, ReportList, staffOutcomes } from "./report-review";
export { SettingsSaveBar, useSettingsSave } from "./community-settings";
