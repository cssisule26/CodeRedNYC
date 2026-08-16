# CodeRed NYC

CodeRed NYC is an extreme-weather decision-support dashboard designed to help New York City EMS planners understand neighborhood heat vulnerability, forecast conditions, recent emergency demand, and nearby response resources from one operating picture.

Built for the New York Public Library and Major League Hacking **Built for NYC** hackathon.

## Live Demo

[Open CodeRed NYC](https://heatsignal-nyc.cssisule.chatgpt.site)

## Project Overview

Extreme heat does not affect every NYC neighborhood equally. CodeRed combines physical exposure, structural vulnerability, EMS demand, and facility context around a selected operating base or dispatch address.

The application is intended for situational awareness and preparedness. It does not replace computer-aided dispatch, official unit-status systems, clinical judgment, or emergency protocols.

## Features

- Base-scoped operational sessions
- Address, place, ZIP code, and neighborhood search
- Interactive NYC heat-vulnerability map
- EMS call-history filtering and visualization
- Hospital and EMS facility overlays
- Location-specific National Weather Service forecasts and alerts
- Neighborhood-specific temperature, humidity, and heat-risk graphs
- Transparent 48-hour EMS demand estimates
- Editable and draggable operational ontology
- Operator-created task queue with completion and archive workflows
- Dashboard-aware CodeRed Agent
- Responsive command-center interface

## Data Sources

- NYC Department of Health and Mental Hygiene Heat Vulnerability Index
- FDNY EMS Incident Dispatch Data through NYC Open Data
- National Weather Service API
- NYC Facilities Database
- NYC Planning GeoSearch
- NYC neighborhood boundary data

## Demand Model

CodeRed begins with recent and historical local EMS demand, then applies bounded adjustments for forecast weather, neighborhood heat vulnerability, and temporal patterns.

**Predicted demand = (0.60 × recent demand + 0.40 × historical demand) × (1 + weather adjustment + HVI adjustment + time adjustment)**

The result is presented as a conservative planning range, not a guaranteed forecast.

## Technology

- TypeScript
- React
- Vinext and Vite
- Leaflet
- TopoJSON
- GeoRaster
- Cloudflare-compatible Sites deployment

## Run Locally

### Requirements

- Node.js 22.13.0 or newer
- npm

### Install and start

```bash
npm ci
npm run dev
```

Open the local address printed in the terminal.

### Production build

```bash
npm run build
```

## Project Structure

```text
app/
  advanced-code-red-dashboard.tsx  Main dashboard and data workflows
  ontology-workspace.tsx           Operational ontology and task system
  codered-advanced.css             Dashboard design system
  page.tsx                         Application entry point
public/                             Static assets
scripts/                            Build and validation helpers
```

## Limitations

- Forecasts depend on the availability and granularity of public APIs.
- Historical EMS data may use geographic units that differ from HVI neighborhoods.
- Modeled call ranges are directional planning estimates.
- Facility markers do not represent verified live capacity or availability.
- Operator-created ontology objects and tasks are session-based in this prototype.

## Future Development

- Extreme cold and wind-chill assessment
- Flooding, severe rain, and street-level exposure
- Wildfire smoke and air-quality events
- Snow, ice, severe wind, and power-outage risk
- Authorized hospital-capacity and unit-status integrations
- Emergency routing and travel-time analysis
- Model back-testing, confidence intervals, and neighborhood-level monitoring

## Author

Created by Chelsea Sisule for the Built for NYC hackathon.
