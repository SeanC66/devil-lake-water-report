# State of Devil Lake

**Is the water in Devil Lake changing?** This page puts three decades of volunteer water-quality readings from Devil Lake, in South Frontenac, Ontario, in one place, site by site.

**[View the page](https://insightsanalytics.info/devil-lake-water-report/)**

It builds on the *Lake Data Report for Devil Lake* (July 13, 2026) by the Lake Partner Program and the Federation of Ontario Cottagers' Associations (FOCA). This is an independent analysis. The Devil Lake Association, FOCA and the Lake Partner Program have not reviewed it.

## What it shows

- **The official results hold up.** Recalculated from the open data, all five averages match the report to within 0.1, and the trends point the same way.
- **Recorded clarity dropped in one step in 2018**, from about 6.7 m to 5.4 m. Whether the lake or the measuring changed is still an open question.
- **Buck and Wolfe lakes did not drop with it.** Each site is compared with itself, so a change of sampling sites can't pass for a trend.
- **Sulphate is falling in all three lakes**, which fits the long decline in acid rain.

## How it works

Ontario's open data is loaded into BigQuery, then modelled and tested with dbt. A Python script exports the results as the JSON and GeoJSON files in `data/`. The page is plain HTML, CSS and JavaScript, using Observable Plot for the charts and MapLibre for the map. This repo holds only the finished page.

## Sources

- [Ontario Lake Partner Program](https://data.ontario.ca/dataset/ontario-lake-partner), Ontario open data
- Lake outline and 1971 depth survey, Ontario GeoHub
- Bedrock geology, Ontario Geological Survey
