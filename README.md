# DemSports

A personal sports app: scores, standings, injuries, odds and news in one place.

It is a static site with no build step, plus `worker.js`, a small Cloudflare Worker that fetches the scores. `api.js` holds everything that talks to the data source
(ESPN's unofficial feeds, which can change without notice). Not affiliated with ESPN.

Lock screen alerts: `watcher.js` checks followed teams' games on a timer and sends web push messages
(`push.js`); `alerts.js` decides what earns an alert.
