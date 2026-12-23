# DemSports

A personal sports app: scores, standings, injuries, odds and news in one place.

It is a static site with no build step, plus `worker.js`, a small Cloudflare Worker that fetches the scores. `api.js` holds everything that talks to the data source
(ESPN's unofficial feeds, which can change without notice). Not affiliated with ESPN.
