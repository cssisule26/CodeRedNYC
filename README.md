# CodeRed NYC

**Neighborhood-level heat intelligence for EMS planning and response.**

[View the live dashboard](https://heatsignal-nyc.cssisule.chatgpt.site)

CodeRed NYC is an emergency-response decision-support dashboard that combines live weather, community heat vulnerability, recent EMS demand, historical call patterns, and nearby response resources. It helps EMS teams understand where heat-related demand may rise, evaluate a specific operating base or dispatch address, and prepare for the next 48 hours.

> [!IMPORTANT]
> CodeRed is a planning prototype. It does not replace 911 computer-aided dispatch, unit-status systems, clinical judgment, official weather guidance, or agency operating procedures.

## Why CodeRed

Extreme heat does not affect every New York City neighborhood equally. The same temperature can produce different medical consequences depending on age, chronic illness, housing conditions, air-conditioning access, tree coverage, poverty, and existing emergency demand.

Citywide weather readings and a standalone heatmap cannot show the full operational picture. CodeRed connects four questions that EMS planners need to answer:

1. What conditions are expected at the incident location?
2. Which nearby communities are most vulnerable?
3. Where has EMS demand recently been highest?
4. Which hospitals and EMS facilities are closest?

## Key Features

### Operations

- Search for a NYC address or select an EMS operating base.
- Automatically identify the nearest dispatch destination after selecting a base.
- Manually override the suggested destination when operational needs differ.
- Update the dashboard, regional forecast, charts, risk assessment, map, and agent context from one action.

### Interactive Map

- Navigate a detailed Leaflet map centered on the selected location.
- Select individual neighborhood regions without obscuring the underlying map.
- Toggle layers for Heat Vulnerability Index, EMS call history, and modeled surge risk.
- Highlight nearby hospitals and EMS facilities.
- Compare nearby communities using location-specific conditions rather than a single citywide value.

### Forecast and Analytics

- Retrieve destination-specific National Weather Service forecasts and active alerts.
- Display temperature, humidity, heat index, precipitation probability, and forecast pressure.
- Compare recent and historical EMS call patterns for ZIP codes associated with the selected area.
- Rank nearby priority neighborhoods using vulnerability, call activity, and forecast conditions.

### Risk Assessment

- Estimate EMS demand across six-hour operating windows for the next 48 hours.
- Show a modeled call range rather than a single overconfident prediction.
- Explain the contribution of recent demand, historical demand, weather, alerts, and HVI.
- Identify the expected peak-pressure window and provide a conservative composite risk score.

### CodeRed Agent

- Ask operational questions in a chatbot-style interface.
- Receive responses grounded in the currently selected destination and dashboard data.
- Explore questions such as:
  - Where might EMS demand be highest?
  - Which nearby neighborhood is most vulnerable?
  - When is the projected peak-pressure window?
  - Which hospitals or EMS bases are closest?

## Data Sources

| Signal | Source | Use in CodeRed |
| --- | --- | --- |
| Heat vulnerability | [NYC DOHMH Heat Vulnerability Index](https://data.cityofnewyork.us/Health/Heat-Vulnerability-Index-Rankings/4mhf-duep/about_data) | Neighborhood-level structural heat vulnerability |
| EMS incidents | [FDNY EMS Incident Dispatch Data](https://data.cityofnewyork.us/Public-Safety/EMS-Incident-Dispatch-Data/76xm-jjuj/about_data) | Recent and historical ZIP-level call aggregates |
| Weather and alerts | [National Weather Service API](https://www.weather.gov/documentation/services-web-api) | Hourly forecasts, humidity, precipitation, and active alerts |
| Facilities | [NYC Facilities Database](https://data.cityofnewyork.us/City-Government/Facilities-Database/ji82-xba5/about_data) | Hospital and EMS facility locations |
| Address search | [NYC Planning GeoSearch](https://geosearch.planninglabs.nyc/) | NYC address and place geocoding |

HVI describes longer-term neighborhood vulnerability and is not a live weather measurement. EMS records are available according to the NYC Open Data publication schedule and are not a live CAD feed. Weather and alert information refreshes from the National Weather Service while the dashboard is active.

## Risk Methodology

CodeRed does not estimate demand from temperature alone. It begins with a local EMS baseline that blends recent and longer-term activity:

$$
D_{base} = 0.60D_{recent} + 0.40D_{historical}
$$

The dashboard then applies bounded adjustments for:

- forecast heat index and humidity;
- time of day and weekend effects;
- active National Weather Service alerts; and
- neighborhood Heat Vulnerability Index.

Conceptually:

$$
R = D_{base} + \Delta_{weather} + \Delta_{alert} + \Delta_{HVI}
$$

Recent spikes and forecast uplift are capped to reduce unrealistic projections. ZIP-level calls are normalized when associated with multiple neighborhood areas. The result is a transparent, directional planning estimate that still requires formal model fitting, back-testing, calibration, and agency validation before operational deployment.

## Technology

- TypeScript and React
- Vinext / Next-compatible application structure
- Leaflet for interactive mapping
- TopoJSON for neighborhood boundaries
- NYC Open Data Socrata APIs
- National Weather Service API
- NYC Planning GeoSearch
- Cloudflare-compatible deployment through OpenAI Sites

## Local Development

### Prerequisites

- Node.js `>=22.13.0`
- npm
- Linux environment with `flock`, `curl`, and GNU `timeout` for the included lifecycle scripts

### Install and run

```bash
npm ci
npm run dev
```

Open the local URL shown in the terminal.

The public datasets used by the current prototype do not require private API keys. Internet access is required to load live maps, weather, geocoding, and NYC Open Data results.

### Available commands

```bash
npm run dev
npm run build
npm run start
npm test
npm run validate:artifact
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local development server |
| `npm run build` | Build and validate the deployable application |
| `npm run start` | Start the built application |
| `npm test` | Build, validate, and verify rendered metadata |
| `npm run validate:artifact` | Validate an existing deployment artifact |

## Project Structure

```text
app/
  advanced-code-red-dashboard.tsx  Main dashboard and data logic
  codered-advanced.css             Dashboard styling
  page.tsx                         Application entry page
  layout.tsx                       Root layout
public/                            Static assets
tests/                             Application verification
scripts/                           Build and validation helpers
worker/                            Cloudflare-compatible worker entry
```

## Limitations

- The demand model is a prototype and has not been clinically or operationally validated.
- Public EMS data is historical and may not reflect current unit availability.
- ZIP-to-neighborhood associations introduce geographic approximation.
- Facility records may lag real-world openings, closures, or temporary status changes.
- The CodeRed Agent provides dashboard guidance, not medical or dispatch instructions.
- Network or upstream API outages can temporarily limit live information.

## Roadmap

CodeRed's next phase is a multi-hazard EMS preparedness platform. Planned directions include:

- extreme cold and wind-chill risk;
- heavy rain and flash-flood exposure;
- snow, ice, and winter access constraints;
- wildfire smoke and air-quality emergencies;
- severe wind, coastal storms, and power outages;
- event and crowd-related demand signals;
- authorized live hospital-capacity and unit-status integrations;
- emergency travel-time and route analysis;
- ZIP-level statistical or machine-learning models trained on joined hourly weather and EMS history;
- rolling back-tests, confidence intervals, calibration, and neighborhood-level performance monitoring; and
- multilingual and accessibility-focused operational interfaces.

## Responsible Use

CodeRed is intended for research, preparedness, and hackathon demonstration. Any production use would require data-governance review, security testing, accessibility testing, documented model performance, ongoing monitoring, and approval from the relevant EMS and public-health authorities.

## License

No license has been selected yet. Until a license is added, the repository remains under standard copyright protection.
