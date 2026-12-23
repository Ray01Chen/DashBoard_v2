# BP9 Production Center guide

Below **Production trend**, **Issue history** has an add form above its history table. Choose the line/station/model/MO, period and multiple issues, then save. Enter each description in its single-line field and use Save immediately to its right. Descriptions also appear in expanded overview lines and numeric production tables. Changes and revocations retain audit history; background refresh keeps drafts and conflicting edits are rejected. Issue filters select matching lines across complete shifts and combine with station, model and MO filters. Output uses the existing MES calculations only; manual output adjustment is removed and retained historical adjustments never affect quantities, targets, charts or exports. Overview issue icons have a clear gap before staff names.

In **Settings → Master data → Issue list**, upload an image and enter its name. There is no built-in icon selector. Upload PNG, JPG or WebP (up to 2 MB), preview it, then save settings. Images have a consistent size across the app; missing images use a neutral placeholder. Overview icons precede staff names and open full event details. Groups, issues and alert colors share one classification area, using OR within a category and AND across categories. White means known non-production; green means producing without alerts. Apart from that filter row, every overview control shares one toolbar: metric modes, date, Today, shift, **Reacquire data**, list order, rotation, display options, export, fullscreen and the refresh countdown. The toolbar scrolls horizontally on narrow screens without wrapping. Display options can independently hide the countdown without stopping refresh, or hide the entire group summary while retaining toolbar controls. Preferences work in normal, fullscreen and rotated views.

The numeric table below the chart follows every chart filter and switches with hourly/cumulative mode. Each station has its own column and stations on the same line share one target column. Only started hours are listed, with distinct missing-data, received-zero and current-hour labels. Dates remain explicit across midnight. Headers and the date/time column stay fixed while the table scrolls. Original production details remain below. Overview trends also connect elapsed missing hours at zero using hollow circles, distinguish received zero with squares, and hide future actuals without altering source records or alert calculations.

Production details show only Back at the top; **Export report** is at the top right of the hourly table, which ends with a total row. Line and model come from the overview and are read-only; work order, stations and issues can still be chosen. Then the output trend chart (hourly / cumulative): a slot with recorded issues turns its point on the line (or station) into a blinking star whose tooltip lists them. The hourly table shows the time slot and numbers only, with N/A where no data arrived. Issue records follow, then alerts and day/night staff at the bottom. Removed: the page date / shift / scope / line group / line selectors, Fetch data again, Clear filters, the per-station summary and the production record table.

> This dashboard uses PostgreSQL and MES synchronization. See [current operations](./MES_POSTGRES.md).

## Login and site access

Choose an authorized active site after signing in; a valid last choice is reused. Remember me lasts 30 days; normal sessions last up to 8 hours. Current site in the header switches sites after pending reports are resolved and reloads the workspace. Older tabs must reload if another tab changed the site. Revoked access and disabled sites are rejected immediately.

Settings, catalogs, targets, personnel and reports belong to the selected site. System Admins manage sites and global accounts, Site Admins manage the current site and its normal users, and Users need explicit feature grants. New users default to view-only. See the [Phase 1 reference and deployment guide](./MULTI_SITE.md) for the schema, APIs and rollback procedure.

Open your deployed Production Center. A manager account manages shared settings; a member account enters production, imports and reviews reports. The in-app User guide follows the logged-in role. Language choices are Chinese / English / Thai in every interface language.

The main page is **Production Overview**. The collapsible left sidebar groups Production, Review & analysis, and Settings & help. Desktop collapse is remembered; hover icons for names. Small screens and fullscreen use a temporary drawer from the header menu. Escape or the backdrop closes it. Language, theme and account stay in the header. Both views use filters → Group Overview → alert filters → line cards → detailed charts. Desktop cards use one horizontal row for identity, signal/status, four metrics, trend, current/next slot and alert summary. Long names have ellipsis with complete text on hover and in details; metrics use shared grid columns and tabular numbers. Full numbers are shown when they fit; only overflowing values use localized compact notation, with exact tooltips and details. All rows keep identical column positions and trend sizes. Intermediate widths switch every card to a two-row metric grid without shrinking fonts or charts. Ordinary mode retains inline expansion; the fullscreen arrow opens the existing detail dialog without growing a row. [Overview screenshot](./images/production-overview.png).

**Options** controls Group Overview, alert summary, filters, title and optional charts, and holds rotate and fullscreen. Changes persist in this browser. Hidden filters remain applied.

[Shared columns and six-digit values](./images/shared-grid-numbers.png) · [Fullscreen display options](./images/fullscreen-display-options.png)

Overview displays all configured line/model cards in saved line order, including lines with problems. Scroll vertically in ordinary mode. Desktop fullscreen uses two compact columns and fits at least ten complete cards at 1366×768 with standard controls; scroll the card region for remaining cards. Smaller screens use one column. Optional charts reduce visible card space without squeezing text or distorting charts. Paging and automatic page rotation have been removed.

Page navigation slides horizontally with a fade over 600ms: next (including wrap) moves left, previous moves right. Each layer retains its own final row layout, preserving readable text while heights change. Reduced-motion preference switches pages directly. Data refresh does not replay the slide.
[Five adaptive rows](./images/fullscreen-adaptive-5.png) · [Three](./images/fullscreen-adaptive-3.png) · [One](./images/fullscreen-adaptive-1.png)

Standard controls have been tested at 1366×768 (ten complete cards) and 1920×1080 (sixteen complete cards), with additional cards available by scrolling.

Line order comes from **Settings → Master data → Lines**: drag ⠿ or use A–Z / Z–A, then **Save settings**; the order is shared by the whole site. The overview follows it, with lines that have no output today (from 08:00) last. There is no personal list order any more.

To apply a schedule, expand **Choose lines**, search a line/group, select individual lines or groups, and use **Select all / Clear selection** when needed. The count includes choices hidden by search. Selection alone does not change settings. Confirm Apply to update the draft, then Save settings to publish; the nearby status distinguishes unsaved and saved settings. [Line selector](./images/line-selection.png).

## Manager: seven setup steps

1. **Master data & shift times:** maintain lines, jobs and shift templates. The station list is read-only: every distinct GROUP_NAME reported by the API, sortable and scrollable. Add default output-source and detail-station keywords one at a time; every day at 08:00 lines without an output source get the matching stations, and each line's default detail stations are refreshed. There is no Model list or manual pairing; model information comes from API data.
2. **People by job:** maintain the roster using the complete job list.
3. **Assign people to lines:** assign day/night teams and owners by line. A line needs no live model data. Resolve differing legacy profiles explicitly.
4. **Line configuration:** choose the line, set the daily target and the output source stations, and review the people summary. Below, every station the API reports for the line is listed; no ordering or jobs are set here. Saving sends the draft and uses the saved settings returned by the server. Production details open by clicking a line in the overview.
5. **Line groups:** organize physical lines.
6. **Alerts & refresh:** configure alert policies, refresh and MES synchronization.
7. **Language & appearance:** shared defaults; browser preferences remain in the header.

The former daily-target URL opens Line configuration. Master-list order is shared site configuration and is published when settings are saved; station order inside a line is shared configuration too.

Save settings at top/bottom publishes the draft. Save draft stays in this browser/account. Page access checks actual prerequisites rather than locking every subsequent step. Version conflicts preserve drafts. Load saved settings confirms before discarding local changes.

![Integrated configuration](./images/line-configuration.png)

## Saved station order

Managers drag the grip in the far-left Order column to place a station before or after another station in the same Line/Model. The sequence number follows the grip. Job and Station inputs align, and up/down buttons are in Actions. **Save settings** publishes the order to station details, fullscreen dialogs and CSV exports. Station IDs, people, targets and the selected output source remain intact.

## Names and page addresses

Display headings omit the Model prefix and split at the first hyphen: `ECD16010094` then `(ORV3-PSU-3KW-AutoLine)`. Further hyphens remain inside the parentheses. Names without a hyphen use one line. Stored identifiers and Excel values remain unchanged.

## Output source and monitoring

Each enabled line/model uses its selected **Output station** for dashboard target, output, gap, trends and alerts. Group totals add units, not every station traversed by the same products. Changing that source updates the active unit’s view immediately. Retired line/model combinations retain their captured historical source; saved station values remain intact.

Normal line clicks open details; full-screen clicks open a station-detail dialog. Closing retains the board group/page. Trend and share charts can be toggled independently. Both views use compact cards. Fullscreen fits compact cards to the available area; scroll the card region to reach remaining lines. Hover long models or open details for complete text; all alert reasons remain available. Phone daily-target cards retain field labels.

Overview displays all configured line/model cards in saved line order, including lines with problems. Scroll vertically in ordinary mode. Desktop fullscreen uses two compact columns and fits at least ten complete cards at 1366×768 with standard controls; scroll the card region for remaining cards. Smaller screens use one column. Optional charts reduce visible card space without squeezing text or distorting charts. Paging and automatic page rotation have been removed.

This pilot requires manual reporting; automatic data integration is planned for a future version. See the [manager walkthrough](./MANAGER_GUIDE.md), [member walkthrough](./MEMBER_GUIDE.md) and [validation record](./VALIDATION.md).

## Unified alerts and production states

Managers open **Settings → Alerts & refresh** (`/settings/alerts`), enable each policy, adjust thresholds, and **Save settings**. The three new policies start disabled. Existing shortfall/idle rules remain independently selectable. Planned UPH and deadline are now automatic; view the baseline in **Daily targets**.

| Policy | Default thresholds |
| --- | --- |
| Performance | Ended, reported production intervals only: Actual / corresponding Target. Green ≥95%, yellow ≥85%, red <85% |
| Completion risk | Required UPH / Planned UPH. Green ≤100%, yellow ≤110%, red >110% |
| Reporting | Both thresholds count from slot end: yellow after the default 10-minute grace; red after 40 total minutes |

Reporting example: grace 30 / red after 45 means red after 45 total minutes, not 75. The red total cannot be below grace. Legacy extra-wait rules are converted to their original effective total (30 + 45 displays 75); review, edit and save the desired total. This preserves existing behavior until deliberately changed.

Only NULL or blank Actual is unreported; every saved **0** is a valid report. Breaks never require Actual. Backfilling clears reporting alerts automatically.

The completion forecast starts at the **last contiguous completed report**, divides remaining target by productive time from that cutoff to the deadline, and excludes breaks. Unreported production is unknown to the forecast; it is never treated as confirmed zero or estimated from recent average output. The reason includes the data cutoff, deadline and planned pace figures. Missing required data shows **NO DATA**; overdue reports mark **STALE**.

The overall light prioritizes **red over yellow**. Green requires every enabled check to be evaluable and normal; no data or all disabled is gray. Only the card border flashes when enabled. Alert reasons are in the expand panel. Reduced-motion mode keeps a static border. Legacy blue/purple rules contribute yellow; optional frame flashing is separate. Open line details to read full reasons and all evaluations. Language changes translate reasons immediately.

Overview cards omit the lamp, production-state text and current interval. Idle time compares two persisted successful GROUPRECORD polls. The first sample only establishes a baseline; the second enables comparison. Unchanged quantities retain that baseline; an increase in an existing period or a new recent period resets idle time to the successful observation time and clears the idle warning. First-time backfill of an ended period does not count as live production. Continuing inactivity follows the saved thresholds, colors and border-blink settings. LASTDATE and shift start never backdate the comparison. Failed or expired samples do not confirm inactivity; breaks pause productive-time counting. Other enabled alerts remain independent. Achievement is labelled Interval, Daily or Cumulative without a help popup. Cards place identity, figures and trend above a full-width personnel footer. Personnel use Name(Job), separated by 、 without shift labels. The roster stays on one line on desktop, fullscreen and mobile; scroll the personnel region horizontally to read long lists.

The existing schedule editor now has a daily timeline: theme colour = production, gray = break. Expand the labelled model's target preview to see its preset allocation. Edit the existing time/type controls; invalid clock times, overlaps (including midnight) and individual slots over 12 hours are flagged. Named templates still require selecting lines, applying and saving.

![Alert policies](./images/unified-alerts.png)
![Production and break timeline](./images/schedule-timeline.png)

Thai, Chinese and English operation instructions are maintained together in the site's existing **User guide** (`/guide`).

![Alert reasons and data cutoff](./images/alert-details.png)

## Automatic Planned UPH

**Settings → Line configuration** shows read-only targets, Planned UPH and productive hours for the whole day and each shift. Planned UPH = target / productive hours, excluding breaks and unscheduled gaps. Day/Night use their allocated targets, so the full daily target is not counted twice. Target edits update the preview immediately; editing the line schedule recalculates it too. Save settings publishes the changes.

For a target of 400 across 3 day hours and 1 night hour, daily UPH is 100. Shift targets are 300/100 and each shift’s UPH is 100. Deadline is automatically the last production interval end in the evaluated plan; breaks are excluded and overnight production keeps its production date.

The risk expresses how much faster than the original planned pace is required; Planned UPH is not a physical machine capacity. Overall signals keep the existing whole-day scope. Missing targets or productive time show NO DATA. Historical forecasts use saved plans; if the original plan cannot be reconstructed, they also show NO DATA.

![Line configuration and target preview](./images/line-configuration.png)

## Overview controls

All non-line overview controls sit in the Group overview panel: one row with the title and unboxed totals beside it, then date, Today, shift, Interval / Daily / Cumulative (and quantity / amount) and group tabs, with refresh countdown, **Options** and **Export report** at the right end (they stay bottom-right when the row wraps). **Options** holds rotate, fullscreen, issue / alert filters and the display toggles. The overview no longer has Fetch data again or Clear filters; manual collection is only on **Settings → MES synchronization records**. Each line card shows target, actual, gap and rate in equal columns without boxes: label top-left, number below, left-aligned.

The right arrow opens **alerts and reported issues only**, including their existing reasons, times and station information. No current alerts is shown when applicable. Measurements are read-only. Users with the issue-edit grant can manage issue records in production details.

The sidebar has five categories: Production, Review & analysis, Settings, Management and Help. Hover, focus or click to open a right-side floating menu; Escape closes it. Only authorized links appear. Menus keep their original routes and do not move other items.

The refresh countdown sits bottom-right in the Group overview panel and reloads from the database when it ends. Hide it in Options without stopping refresh. Collection interval and manual fetches live on MES synchronization records.

In **Settings → Line configuration**, stations are the GROUP_NAME values GROUPRECORD reports for the line; choose one or more output stations and click **Save settings**. Output stations add up to the line total. **Production details → Station production detail** shows business counts by station, model, MO and time, with sorting and pagination. Extra stations do not add to overview output or affect its targets and alerts. Execution, errors and technical records remain in **MES synchronization records**.

New models returned by GROUPRECORD for a configured line are discovered automatically. The overview displays models observed at the output source; models found only at additional stations stay in production details. Model output stays separate; each model receives the complete manual daily line target.

To update one line, select the production date and shift, expand its overview card and click **Fetch this line again**. Only that line's checked stations are requested. Overnight shifts fetch the applicable source calendar dates, without requesting future dates. All models share one refresh; their buttons show **Updating…** until saved data is reread. Counts, curves and alerts update while order and expansion stay unchanged. Other lines retain their normal background schedule. The action works in normal, fullscreen and rotated views. Members do not see it; lines without eligible checked stations have a disabled button. Requests, results and errors remain in **MES synchronization records**.

Under **Settings → Master data → Schedule templates and line times**, choose a line or template. Each break has an **Include in target** checkbox. Unchecked breaks have target 0; checked breaks contribute their minutes to allocation without changing the daily goal. Click **Save settings**. Template edits still require the existing apply-to-lines action. Clock-hour reports combine the eligible minutes within each hour. The switch does not turn a break into production, add productive hours or enable idle alerts during breaks. Real output received during breaks remains visible. Legacy breaks default to unchecked; completed production days keep their captured schedule and choices.

Use **Rotate screen 90° / Restore orientation** in the overview **Options** in normal or fullscreen mode. The same overview and toolbar rotate clockwise, with available width and height exchanged for a physically upright monitor. This is not a separate card layout. Dates, shifts, filters, line order, values, targets, personnel and alerts stay unchanged; scroll to reach all lines and long personnel lists. Rotation does not trigger API collection or change refresh intervals. Display preferences are stored per account and site in this browser and survive reload and login, without changing other accounts. **Display options → Restore display defaults** restores the original orientation and default sections. Old portrait-layout preferences do not enable rotation. This rotates the web overview, not Windows display settings; if Windows is already set to Portrait, keep the web overview in its original orientation. Section visibility works in normal, fullscreen and rotated overview.
