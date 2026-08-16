"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LayerGroup as LeafletLayerGroup, Map as LeafletMap } from "leaflet";
import { feature as topojsonFeature } from "topojson-client";
import OntologyWorkspace, {
  type OntologyObject,
  type OntologyRecommendation,
  type OntologyRelation,
  type OntologyStatus,
} from "./ontology-workspace";

type Borough =
  | "MANHATTAN"
  | "BRONX"
  | "BROOKLYN"
  | "QUEENS"
  | "STATEN ISLAND";

type HviRow = {
  NTACode: string;
  GEOCODE: string;
  GEONAME: string;
  HVI_RANK: string;
};

type NtaZipRow = {
  GEOCODE: number;
  NTACode: string;
  GEONAME: string;
  zipcode: string;
};

type BoundaryFeature = {
  type: "Feature";
  properties: {
    NTA2020: string;
    GEOCODE: number;
    GEONAME: string;
  };
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][] | number[][][][];
  };
};

type FacilityRow = {
  uid: string;
  facname: string;
  address?: string;
  boro: Borough;
  zipcode?: string;
  latitude: string;
  longitude: string;
  factype?: string;
  opname?: string;
};

type Facility = FacilityRow & { kind: "ems" | "hospital" };

type LocationPoint = {
  label: string;
  lat: number;
  lon: number;
  zip?: string;
  borough?: Borough;
  source: "facility" | "address" | "hvi-zone";
};

type ForecastPeriod = {
  number: number;
  startTime: string;
  temperature: number;
  temperatureUnit: string;
  shortForecast: string;
  probabilityOfPrecipitation?: { value: number | null };
  relativeHumidity?: { value: number | null };
  windSpeed?: string;
};

type NwsAlert = {
  id: string;
  properties?: {
    event?: string;
    headline?: string;
    description?: string;
    instruction?: string;
    severity?: string;
    urgency?: string;
    effective?: string;
    expires?: string;
  };
};

type LayerMode = "hvi" | "surface" | "calls" | "surge" | "none";
type CallScope = "heat" | "all";
type DashboardSection = "operations" | "map" | "ontology" | "risk" | "agent" | "sources";

type CallZipRow = { zipcode: string; calls: string };
type CallDayRow = { day: string; calls: string };
type RegionalCallDayRow = CallDayRow & { zipcode: string };
type CallBoroughRow = { borough: string; calls: string };

type HistoryBundle = {
  zips: CallZipRow[];
  days: CallDayRow[];
  boroughs: CallBoroughRow[];
};

type AgentAnswer = {
  heading: string;
  body: string;
  evidence: string[];
};

type AgentMessage =
  | { id: string; role: "user"; body: string }
  | { id: string; role: "agent"; heading: string; body: string; evidence: string[] };

type ForecastChartPoint = {
  label: string;
  temperature: number;
  humidity: number | null;
  risk: number;
};

type PriorityRow = {
  code: string;
  name: string;
  zip: string;
  calls: number;
  hvi: number;
  priority: number;
};

type RiskWindow = {
  label: string;
  startTime: string;
  temperature: number;
  heatIndex: number;
  humidity: number;
  predictedCalls: number;
  lowerCalls: number;
  upperCalls: number;
  heatUplift: number;
  score: number;
  level: "Routine" | "Guarded" | "Elevated" | "High";
};

type Zone = {
  feature: BoundaryFeature;
  code: string;
  name: string;
  zips: string[];
  zip: string;
  score: number;
  borough: Borough;
  center: [number, number];
};

const HVI_URL =
  "https://a816-dohbesp.nyc.gov/IndicatorPublic/data-features/hvi/hvi-nta-2020.csv";
const NTA_ZIP_URL =
  "https://a816-dohbesp.nyc.gov/IndicatorPublic/data-features/hvi/nta_zip_collapsed.json";
const NTA_TOPOLOGY_URL =
  "https://raw.githubusercontent.com/nychealth/EHDP-data/production/geography/NTA_2020.topo.json";
const SURFACE_HEAT_RASTER_URL =
  "https://newyorkcitycouncil.github.io/heat_map/data/output/f_deviation_smooth.tif";
const FACILITY_FIELDS =
  "uid,facname,address,boro,zipcode,latitude,longitude,factype,opname";
const EMS_FACILITY_URL =
  "https://data.cityofnewyork.us/resource/ji82-xba5.json?" +
  new URLSearchParams({
    $limit: "200",
    $select: FACILITY_FIELDS,
    $where:
      "facsubgrp='OTHER EMERGENCY SERVICES' AND (factype='AMBULANCE STATION' OR factype='EMERGENCY MEDICAL STATION' OR factype='EMERGENCY MEDICL STN')",
  }).toString();
const HOSPITAL_FACILITY_URL =
  "https://data.cityofnewyork.us/resource/ji82-xba5.json?" +
  new URLSearchParams({
    $limit: "200",
    $select: FACILITY_FIELDS,
    $where:
      "facsubgrp='HOSPITALS AND CLINICS' AND factype in('HOSPITAL','ACUTE CARE HOSPITAL','OFF-CAMPUS EMERGENCY DEPARTMENT')",
  }).toString();

const heatColors: Record<number, string> = {
  1: "#f3d9a8",
  2: "#edb765",
  3: "#e77f48",
  4: "#d7463f",
  5: "#8e1d2f",
};

const surfaceHeatStops = [
  { value: -8, color: "#253494" },
  { value: -6, color: "#2c7fb8" },
  { value: -4, color: "#41b6c4" },
  { value: -2, color: "#a1dab4" },
  { value: 0, color: "#ffffcc" },
  { value: 2, color: "#fed976" },
  { value: 4, color: "#fd8d3c" },
  { value: 6, color: "#e31a1c" },
  { value: 8, color: "#800026" },
];

function surfaceHeatColor(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > 100) return "rgba(0,0,0,0)";
  const bounded = Math.max(-8, Math.min(8, value));
  const stop = surfaceHeatStops.find((candidate) => bounded <= candidate.value);
  return stop?.color ?? surfaceHeatStops[surfaceHeatStops.length - 1].color;
}

function surgeColor(score: number): string {
  if (score >= 80) return "#7f1725";
  if (score >= 65) return "#c92f3a";
  if (score >= 50) return "#e76f45";
  if (score >= 35) return "#efb35b";
  return "#e8d6ad";
}

const riskLabels: Record<number, string> = {
  1: "Lower relative vulnerability",
  2: "Moderate-low vulnerability",
  3: "Moderate vulnerability",
  4: "High vulnerability",
  5: "Highest relative vulnerability",
};

const boroughLabels: Record<Borough, string> = {
  MANHATTAN: "Manhattan",
  BRONX: "Bronx",
  BROOKLYN: "Brooklyn",
  QUEENS: "Queens",
  "STATEN ISLAND": "Staten Island",
};

const sectionTitles: Record<DashboardSection, string> = {
  operations: "Base Command",
  map: "Live Response Map",
  ontology: "Operational Ontology",
  risk: "Forecast & Risk",
  agent: "Operations Agent",
  sources: "Data & Sources",
};

const dashboardSections: DashboardSection[] = [
  "operations",
  "map",
  "ontology",
  "risk",
  "agent",
  "sources",
];

function boroughForZip(zip: string): Borough {
  if (/^(100|101|102)/.test(zip)) return "MANHATTAN";
  if (/^103/.test(zip)) return "STATEN ISLAND";
  if (/^104/.test(zip)) return "BRONX";
  if (/^112/.test(zip)) return "BROOKLYN";
  return "QUEENS";
}

function normalizeBorough(value?: string): Borough | undefined {
  const normalized = value?.toUpperCase();
  if (normalized === "NEW YORK" || normalized === "MANHATTAN") return "MANHATTAN";
  if (normalized === "STATEN ISLAND" || normalized === "RICHMOND") return "STATEN ISLAND";
  if (normalized === "BROOKLYN" || normalized === "KINGS") return "BROOKLYN";
  if (normalized === "BRONX") return "BRONX";
  if (normalized === "QUEENS") return "QUEENS";
  return undefined;
}

function featurePoints(feature: BoundaryFeature): number[][] {
  const polygons =
    feature.geometry.type === "Polygon"
      ? [feature.geometry.coordinates as number[][][]]
      : (feature.geometry.coordinates as number[][][][]);
  return polygons.flatMap((polygon) => polygon.flatMap((ring) => ring));
}

function featureCenter(feature: BoundaryFeature): [number, number] {
  const points = featurePoints(feature);
  const bounds = points.reduce(
    (result, [lon, lat]) => ({
      minLon: Math.min(result.minLon, lon),
      minLat: Math.min(result.minLat, lat),
      maxLon: Math.max(result.maxLon, lon),
      maxLat: Math.max(result.maxLat, lat),
    }),
    { minLon: Infinity, minLat: Infinity, maxLon: -Infinity, maxLat: -Infinity },
  );
  return [(bounds.minLon + bounds.maxLon) / 2, (bounds.minLat + bounds.maxLat) / 2];
}

function cleanFacilities(rows: FacilityRow[], kind: Facility["kind"]): Facility[] {
  const seen = new Set<string>();
  return rows
    .filter(
      (row) =>
        normalizeBorough(row.boro) &&
        Number.isFinite(Number(row.latitude)) &&
        Number.isFinite(Number(row.longitude)),
    )
    .filter((row) => {
      const key = `${row.facname}|${row.latitude}|${row.longitude}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((row) => ({ ...row, boro: normalizeBorough(row.boro)!, kind }))
    .sort((a, b) => a.facname.localeCompare(b.facname));
}

function formatHour(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    timeZone: "America/New_York",
  }).format(new Date(value));
}

function formatForecastWindow(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    hour: "numeric",
    timeZone: "America/New_York",
  }).format(new Date(value));
}

function fahrenheit(period: ForecastPeriod): number {
  return period.temperatureUnit === "C"
    ? Math.round(period.temperature * 1.8 + 32)
    : period.temperature;
}

function heatIndexF(temperature: number, humidity: number): number {
  const simple = 0.5 * (temperature + 61 + (temperature - 68) * 1.2 + humidity * 0.094);
  if ((simple + temperature) / 2 < 80) return Math.round((simple + temperature) / 2);
  let value =
    -42.379 +
    2.04901523 * temperature +
    10.14333127 * humidity -
    0.22475541 * temperature * humidity -
    0.00683783 * temperature ** 2 -
    0.05481717 * humidity ** 2 +
    0.00122874 * temperature ** 2 * humidity +
    0.00085282 * temperature * humidity ** 2 -
    0.00000199 * temperature ** 2 * humidity ** 2;
  if (humidity < 13 && temperature >= 80 && temperature <= 112) {
    value -= ((13 - humidity) / 4) * Math.sqrt((17 - Math.abs(temperature - 95)) / 17);
  } else if (humidity > 85 && temperature >= 80 && temperature <= 87) {
    value += ((humidity - 85) / 10) * ((87 - temperature) / 5);
  }
  return Math.round(value);
}

function inclusiveDays(fromDate: string, toDate: string): number {
  const from = new Date(`${fromDate}T00:00:00Z`).getTime();
  const to = new Date(`${toDate}T00:00:00Z`).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 1;
  return Math.max(1, Math.round((to - from) / 86_400_000) + 1);
}

function formatDateTime(value?: string): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  }).format(new Date(value));
}

function haversineMiles(
  lon1: number,
  lat1: number,
  lon2: number,
  lat2: number,
): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const radius = 3958.8;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) ** 2;
  return radius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function nearestZone(zones: Zone[], point: LocationPoint): Zone | undefined {
  return [...zones].sort(
    (a, b) =>
      haversineMiles(point.lon, point.lat, a.center[0], a.center[1]) -
      haversineMiles(point.lon, point.lat, b.center[0], b.center[1]),
  )[0];
}

function locationFromFacility(facility: Facility): LocationPoint {
  return {
    label: facility.facname,
    lat: Number(facility.latitude),
    lon: Number(facility.longitude),
    zip: facility.zipcode,
    borough: facility.boro,
    source: "facility",
  };
}

function locationFromZone(zone: Zone): LocationPoint {
  return {
    label: zone.name,
    lat: zone.center[1],
    lon: zone.center[0],
    zip: zone.zip,
    borough: zone.borough,
    source: "hvi-zone",
  };
}

function facilitySuggestion(facility: Facility): string {
  return `${facility.facname} — ${facility.address ?? facility.zipcode ?? boroughLabels[facility.boro]}`;
}

function parseHviCsv(csv: string): HviRow[] {
  const [headerLine, ...lines] = csv.trim().split(/\r?\n/);
  const headers = headerLine.split(",");
  const index = (name: string) => headers.indexOf(name);
  return lines.map((line) => {
    const values = line.split(",");
    return {
      NTACode: values[index("NTACode")],
      GEOCODE: values[index("GEOCODE")],
      GEONAME: values[index("GEONAME")],
      HVI_RANK: values[index("HVI_RANK")],
    };
  }).filter((row) => row.NTACode && Number.isFinite(Number(row.HVI_RANK)));
}

function topologyFeatures(topology: unknown): BoundaryFeature[] {
  const typed = topology as {
    type: "Topology";
    objects: { collection: unknown };
    arcs: unknown[];
  };
  const collection = topojsonFeature(
    typed as Parameters<typeof topojsonFeature>[0],
    typed.objects.collection as Parameters<typeof topojsonFeature>[1],
  ) as unknown as { features?: BoundaryFeature[] };
  return collection.features ?? [];
}

function emsAggregateUrl(
  select: string,
  where: string,
  group: string,
  order: string,
  limit: string,
): string {
  return (
    "https://data.cityofnewyork.us/resource/76xm-jjuj.json?" +
    new URLSearchParams({
      $select: select,
      $where: where,
      $group: group,
      $order: order,
      $limit: limit,
    }).toString()
  );
}

async function fetchEmsHistory(
  fromDate: string,
  toDate: string,
  scope: CallScope,
): Promise<HistoryBundle> {
  const typeFilter = scope === "heat" ? " and final_call_type='HEAT'" : "";
  const dateFilter = `incident_datetime between '${fromDate}T00:00:00' and '${toDate}T23:59:59'`;
  const zipWhere = `${dateFilter}${typeFilter} and zipcode is not null`;
  const baseWhere = `${dateFilter}${typeFilter}`;
  const [zipResponse, dayResponse, boroughResponse] = await Promise.all([
    fetch(
      emsAggregateUrl(
        "zipcode,count(*) as calls",
        zipWhere,
        "zipcode",
        "calls DESC",
        "250",
      ),
    ),
    fetch(
      emsAggregateUrl(
        "date_trunc_ymd(incident_datetime) as day,count(*) as calls",
        baseWhere,
        "day",
        "calls DESC",
        "400",
      ),
    ),
    fetch(
      emsAggregateUrl(
        "borough,count(*) as calls",
        baseWhere,
        "borough",
        "calls DESC",
        "10",
      ),
    ),
  ]);
  if (!zipResponse.ok || !dayResponse.ok || !boroughResponse.ok) {
    throw new Error("FDNY EMS history is temporarily unavailable");
  }
  return {
    zips: (await zipResponse.json()) as CallZipRow[],
    days: (await dayResponse.json()) as CallDayRow[],
    boroughs: (await boroughResponse.json()) as CallBoroughRow[],
  };
}

async function fetchRegionalEmsTrend(
  fromDate: string,
  toDate: string,
  scope: CallScope,
  zipcodes: string[],
): Promise<RegionalCallDayRow[]> {
  if (!zipcodes.length) return [];
  const typeFilter = scope === "heat" ? " and final_call_type='HEAT'" : "";
  const dateFilter = `incident_datetime between '${fromDate}T00:00:00' and '${toDate}T23:59:59'`;
  const zipFilter = zipcodes.map((zip) => `'${zip.replace(/'/g, "")}'`).join(",");
  const response = await fetch(
    emsAggregateUrl(
      "date_trunc_ymd(incident_datetime) as day,zipcode,count(*) as calls",
      `${dateFilter}${typeFilter} and zipcode in(${zipFilter})`,
      "day,zipcode",
      "day ASC",
      "1000",
    ),
  );
  if (!response.ok) throw new Error("Regional EMS history is temporarily unavailable");
  return (await response.json()) as RegionalCallDayRow[];
}

function findFacilityMatch(query: string, facilities: Facility[]): Facility | undefined {
  const normalized = query.trim().toLowerCase();
  return facilities.find(
    (facility) =>
      facility.facname.toLowerCase() === normalized ||
      facilitySuggestion(facility).toLowerCase() === normalized,
  );
}

function Sparkline({
  values,
  color = "#168de2",
  fill = "#d9ecfb",
  bars = false,
}: {
  values: number[];
  color?: string;
  fill?: string;
  bars?: boolean;
}) {
  const series = values.length ? values : [0, 0, 0, 0, 0, 0];
  const width = 180;
  const height = 48;
  const maximum = Math.max(1, ...series);
  const minimum = bars ? 0 : Math.min(...series);
  const span = Math.max(1, maximum - minimum);
  const points = series.map((value, index) => {
    const x = series.length === 1 ? width / 2 : (index / (series.length - 1)) * width;
    const y = height - 4 - ((value - minimum) / span) * (height - 10);
    return [x, y] as const;
  });

  return (
    <svg className="metric-sparkline" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {bars ? series.map((value, index) => {
        const gap = 7;
        const barWidth = (width - gap * (series.length - 1)) / series.length;
        const barHeight = Math.max(3, (value / maximum) * (height - 6));
        return <rect key={index} x={index * (barWidth + gap)} y={height - barHeight} width={barWidth} height={barHeight} rx="2" fill={index === series.length - 1 ? color : fill} />;
      }) : (
        <>
          <path d={`M ${points.map(([x, y]) => `${x} ${y}`).join(" L ")} L ${width} ${height} L 0 ${height} Z`} fill={fill} opacity=".72" />
          <polyline points={points.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

function ResponseAnalytics({
  forecastSeries,
  callTrend,
  priorities,
  regionName,
  selectedAreaCode,
  onSelectZone,
}: {
  forecastSeries: ForecastChartPoint[];
  callTrend: Array<{ label: string; calls: number }>;
  priorities: PriorityRow[];
  regionName: string;
  selectedAreaCode?: string;
  onSelectZone: (areaCode: string) => void;
}) {
  const chartWidth = 620;
  const chartHeight = 210;
  const padX = 34;
  const padTop = 18;
  const plotHeight = 145;
  const maxTemperature = Math.max(90, ...forecastSeries.map((point) => point.temperature));
  const minTemperature = Math.min(65, ...forecastSeries.map((point) => point.temperature));
  const temperatureSpan = Math.max(1, maxTemperature - minTemperature);
  const forecastX = (index: number) => padX + (index / Math.max(1, forecastSeries.length - 1)) * (chartWidth - padX * 2);
  const temperatureY = (value: number) => padTop + plotHeight - ((value - minTemperature) / temperatureSpan) * plotHeight;
  const temperaturePoints = forecastSeries.map((point, index) => `${forecastX(index)},${temperatureY(point.temperature)}`).join(" ");
  const maxCalls = Math.max(1, ...callTrend.map((point) => point.calls));

  return (
    <section className="analytics-board" aria-label="Heat and EMS analytics">
      <header>
        <div><span>REGIONAL OPERATIONAL ANALYTICS</span><h2>{regionName} heat demand outlook</h2></div>
        <div className="analytics-key"><span><i className="key-risk" /> Relative heat risk</span><span><i className="key-temp" /> Temperature</span></div>
      </header>
      <div className="analytics-grid">
        <article className="forecast-analytics">
          <div className="chart-title"><div><strong>Six-hour forecast pressure</strong><small>Fresh NWS grid forecast for this destination</small></div><b>{forecastSeries[0] ? `${forecastSeries[0].risk}/100` : "Pending"}</b></div>
          {forecastSeries.length ? (
            <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} role="img" aria-label="Forecast temperature and relative heat risk over six hours">
              {[0, 1, 2, 3].map((line) => <line key={line} x1={padX} y1={padTop + (line * plotHeight) / 3} x2={chartWidth - padX} y2={padTop + (line * plotHeight) / 3} stroke="#e7edf2" strokeWidth="1" />)}
              {forecastSeries.map((point, index) => {
                const x = forecastX(index);
                const barHeight = (point.risk / 100) * plotHeight;
                return <rect key={point.label} x={x - 18} y={padTop + plotHeight - barHeight} width="36" height={barHeight} rx="3" fill={index === 0 ? "#168de2" : "#b9dcf6"} />;
              })}
              <polyline points={temperaturePoints} fill="none" stroke="#dc3f48" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              {forecastSeries.map((point, index) => <circle key={`${point.label}-temp`} cx={forecastX(index)} cy={temperatureY(point.temperature)} r="4" fill="white" stroke="#dc3f48" strokeWidth="2.5" />)}
              {forecastSeries.map((point, index) => <g key={`${point.label}-label`}><text x={forecastX(index)} y="186" textAnchor="middle" className="chart-axis-label">{point.label}</text><text x={forecastX(index)} y="204" textAnchor="middle" className="chart-value-label">{point.temperature}°</text></g>)}
            </svg>
          ) : <div className="analytics-empty">Connecting to the National Weather Service forecast.</div>}
        </article>

        <article className="calls-analytics">
          <div className="chart-title"><div><strong>Neighborhood EMS trend</strong><small>Calls from ZIPs associated with {regionName}</small></div><b>{callTrend.reduce((sum, point) => sum + point.calls, 0).toLocaleString()}</b></div>
          <div className="call-bars" role="img" aria-label="Daily EMS calls in the selected date range">
            {callTrend.length ? callTrend.map((point) => <div key={point.label} title={`${point.label}: ${point.calls.toLocaleString()} calls`}><span style={{ height: `${Math.max(8, (point.calls / maxCalls) * 100)}%` }} /><small>{point.label}</small></div>) : <p>Call history is loading.</p>}
          </div>
        </article>

        <aside className="priority-ranking">
          <div className="ranking-title"><strong>Nearby priority neighborhoods</strong><small>Local HVI, calls, and current forecast</small></div>
          <div className="ranking-list">
            {priorities.slice(0, 6).map((row, index) => <button type="button" key={row.code} className={row.code === selectedAreaCode ? "active" : ""} onClick={() => onSelectZone(row.code)}><i>{index + 1}</i><span><strong>{row.name}</strong><small>HVI {row.hvi}/5 · {Math.round(row.calls).toLocaleString()} calls</small></span><b>{Math.round(row.priority)}</b></button>)}
          </div>
        </aside>
      </div>
    </section>
  );
}

function RiskAssessment({
  regionName,
  hvi,
  riskWindows,
  dailyBaseline,
  recentDaily,
  historicalDaily,
  historyPeriod,
  weatherUpdated,
  hasAlert,
  onOpenMap,
}: {
  regionName: string;
  hvi: number;
  riskWindows: RiskWindow[];
  dailyBaseline: number;
  recentDaily: number;
  historicalDaily: number;
  historyPeriod: string;
  weatherUpdated: string | null;
  hasAlert: boolean;
  onOpenMap: () => void;
}) {
  const peak = [...riskWindows].sort((a, b) => b.score - a.score)[0];
  const first = riskWindows[0];
  const projectedTotal = Math.round(
    riskWindows.reduce((sum, window) => sum + window.predictedCalls, 0),
  );
  const totalUncertainty = Math.max(2, Math.sqrt(projectedTotal) * 1.4 + projectedTotal * 0.06);
  const lowerTotal = Math.max(0, Math.round(projectedTotal - totalUncertainty));
  const upperTotal = Math.max(1, Math.round(projectedTotal + totalUncertainty));
  const maxCalls = Math.max(1, ...riskWindows.map((window) => window.upperCalls));
  const maxHeatIndex = Math.max(0, ...riskWindows.map((window) => window.heatIndex));
  const maxHumidity = Math.max(0, ...riskWindows.map((window) => window.humidity));
  const hviPressure = (hvi / 5) * 100;
  const heatPressure = Math.min(100, Math.max(0, ((maxHeatIndex - 75) / 30) * 100));
  const humidityPressure = Math.min(100, Math.max(0, ((maxHumidity - 45) / 45) * 100));
  const recentPressure = historicalDaily
    ? Math.min(100, Math.max(0, 50 + ((recentDaily / historicalDaily) - 1) * 100))
    : 0;
  const historicalPressure = dailyBaseline
    ? Math.min(100, Math.max(8, (historicalDaily / dailyBaseline) * 50))
    : 0;

  return (
    <section className="risk-assessment-section" aria-label="48-hour EMS heat risk assessment">
      <div className="section-heading risk-heading">
        <span>03</span>
        <div><p>FORECAST DECISION SUPPORT</p><h2>{regionName} · 48-hour EMS demand assessment</h2></div>
        <small>{weatherUpdated ? `NWS updated ${formatDateTime(weatherUpdated)}` : "Waiting for destination forecast"}</small>
      </div>

      <div className="risk-command-grid">
        <article className={`risk-score-card ${first?.level.toLowerCase() ?? "routine"}`}>
          <div className="risk-score-header"><span>COMPOSITE RISK</span><i>{first?.level ?? "Pending"}</i></div>
          <strong>{first?.score ?? "—"}<small>/100</small></strong>
          <p>{hasAlert ? "Active NWS heat alert increases command attention." : "No active NWS heat alert at the selected destination."}</p>
          <div className="risk-score-track"><i style={{ width: `${first?.score ?? 0}%` }} /></div>
        </article>
        <article className="risk-metric-card"><span>PROJECTED 48H EMS VOLUME</span><strong>{riskWindows.length ? projectedTotal.toLocaleString() : "—"}</strong><p>{riskWindows.length ? `${lowerTotal.toLocaleString()}–${upperTotal.toLocaleString()} modeled range` : "Loading forecast windows"}</p></article>
        <article className="risk-metric-card"><span>PEAK PRESSURE WINDOW</span><strong>{peak?.label ?? "—"}</strong><p>{peak ? `${peak.score}/100 · ${peak.heatIndex}°F heat index · ${peak.lowerCalls}–${peak.upperCalls} calls` : "Waiting for 48-hour weather"}</p></article>
        <article className="risk-metric-card"><span>BLENDED LOCAL BASELINE</span><strong>{dailyBaseline ? dailyBaseline.toFixed(1) : "—"}<small>/day</small></strong><p>60% last 7 days in range + 40% full-period history</p></article>
      </div>

      <div className="risk-analysis-grid">
        <article className="demand-forecast-card">
          <header><div><span>PREDICTED EMS CALL VOLUME</span><strong>Six-hour operating windows</strong></div><div className="demand-key"><i /> Modeled calls <b /> Heat index</div></header>
          {riskWindows.length ? (
            <div className="demand-chart" role="img" aria-label="Predicted EMS call volume and heat index for the next 48 hours">
              {riskWindows.map((window) => (
                <div className="demand-column" key={window.startTime}>
                  <div className="demand-plot">
                    <em style={{ bottom: `${Math.min(94, Math.max(12, ((window.heatIndex - 65) / 45) * 100))}%` }}>{window.heatIndex}°</em>
                    <i style={{ height: `${Math.max(8, (window.predictedCalls / maxCalls) * 100)}%` }} />
                  </div>
                  <strong>{Math.round(window.predictedCalls)}</strong>
                  <span>{window.label}</span>
                </div>
              ))}
            </div>
          ) : <div className="risk-empty">Connecting to the NWS 48-hour forecast and regional EMS history.</div>}
        </article>

        <aside className="risk-factor-card">
          <header><span>MODEL PRESSURE FACTORS</span><strong>What is driving this score</strong></header>
          {[
            ["Recent local demand", recentPressure, `${recentDaily.toFixed(1)} calls/day`],
            ["Historical pattern", historicalPressure, `${historicalDaily.toFixed(1)} calls/day · ${historyPeriod}`],
            ["Forecast heat stress", heatPressure, `${maxHeatIndex || "—"}°F max index`],
            ["Relative humidity", humidityPressure, `${maxHumidity || "—"}% peak RH`],
            ["Heat vulnerability", hviPressure, `HVI ${hvi || "—"}/5 · modifies heat sensitivity`],
          ].map(([label, value, detail]) => (
            <div className="risk-factor" key={String(label)}>
              <div><span>{label}</span><small>{detail}</small></div>
              <div className="factor-track"><i style={{ width: `${Number(value)}%` }} /></div>
            </div>
          ))}
          <button type="button" onClick={onOpenMap}>Open forecast-risk map</button>
        </aside>
      </div>

      <div className="risk-window-strip">
        {riskWindows.map((window) => (
          <article key={`${window.startTime}-detail`} className={window.level.toLowerCase()}>
            <div><span>{window.label}</span><i>{window.level}</i></div>
            <strong>{window.lowerCalls}–{window.upperCalls}<small> calls</small></strong>
            <p>{window.temperature}°F air · {window.heatIndex}°F index · {window.humidity}% RH</p>
            <small>Forecast adjustment +{window.heatUplift}%</small>
          </article>
        ))}
      </div>

      <div className="risk-methodology">
        <div><span>MODEL</span><strong>Recent + historical + weather</strong><p>Projected calls begin with a ZIP-normalized local rate: 60% from the last seven days in the selected range and 40% from the full-period history. NWS heat index, humidity, time of day, weekend effects, active alerts, and HVI heat sensitivity then make bounded adjustments.</p></div>
        <div><span>INTERPRETATION</span><strong>Conservative directional estimate</strong><p>ZIP calls are divided across neighborhoods that share each ZIP and normalized across the selected area&apos;s associated ZIPs. Recent spikes are capped before blending, and forecast uplift is limited. This prototype must not replace CAD, unit-status, or clinical protocols.</p></div>
        <div><span>NEXT VALIDATION STEP</span><strong>Fit and back-test by ZIP</strong><p>Join historical EMS calls to hourly weather, then test calls ~ heat index + humidity + weekday with rolling time splits before operational use.</p></div>
      </div>
    </section>
  );
}

function ResponseMap({
  zones,
  facilities,
  base,
  destination,
  selectedAreaCode,
  layerMode,
  callCounts,
  callScope,
  surgeScores,
  surgePeriod,
  showHospitals,
  showEms,
  onSelectZone,
}: {
  zones: Zone[];
  facilities: Facility[];
  base: LocationPoint | null;
  destination: LocationPoint | null;
  selectedAreaCode?: string;
  layerMode: LayerMode;
  callCounts: Map<string, number>;
  callScope: CallScope;
  surgeScores: Map<string, number>;
  surgePeriod?: ForecastPeriod;
  showHospitals: boolean;
  showEms: boolean;
  onSelectZone: (areaCode: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const overlayRef = useRef<LeafletLayerGroup | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const renderTokenRef = useRef(0);
  const [mapReady, setMapReady] = useState(false);
  const [surfaceStatus, setSurfaceStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !containerRef.current || mapRef.current) return;
      leafletRef.current = L;
      const map = L.map(containerRef.current, {
        zoomControl: true,
        attributionControl: true,
      }).setView([40.7128, -74.006], 11);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "© OpenStreetMap contributors",
      }).addTo(map);
      mapRef.current = map;
      overlayRef.current = L.layerGroup().addTo(map);
      setMapReady(true);
    });
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      overlayRef.current = null;
    };
  }, []);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const overlay = overlayRef.current;
    if (!mapReady || !L || !map || !overlay) return;
    const renderToken = ++renderTokenRef.current;
    overlay.clearLayers();

    if (layerMode === "surface") {
      setSurfaceStatus("loading");
      void (async () => {
        try {
          const [rasterResponse, parseModule, layerModule] = await Promise.all([
            fetch(SURFACE_HEAT_RASTER_URL),
            import("georaster"),
            import("georaster-layer-for-leaflet"),
          ]);
          if (!rasterResponse.ok) throw new Error("Surface heat raster unavailable");
          const georaster = await parseModule.default(await rasterResponse.arrayBuffer());
          if (renderTokenRef.current !== renderToken) return;
          const GeoRasterLayer = layerModule.default;
          const rasterLayer = new GeoRasterLayer({
            georaster,
            opacity: 0.64,
            resolution: 96,
            pixelValuesToColorFn: (values: number[]) => surfaceHeatColor(values[0]),
          });
          overlay.addLayer(rasterLayer);
          setSurfaceStatus("ready");
        } catch {
          if (renderTokenRef.current === renderToken) setSurfaceStatus("error");
        }
      })();
    } else {
      setSurfaceStatus("idle");
    }

    if (layerMode !== "none" && zones.length) {
      const collection = {
        type: "FeatureCollection" as const,
        features: zones.map((zone) => zone.feature),
      };
      const maxCalls = Math.max(1, ...callCounts.values());
      const zoneLayer = L.geoJSON(collection as GeoJSON.FeatureCollection, {
        style: (feature) => {
          const areaCode = String(feature?.properties?.NTA2020 ?? "");
          const score = zones.find((zone) => zone.code === areaCode)?.score ?? 0;
          const calls = callCounts.get(areaCode) ?? 0;
          const surgeScore = surgeScores.get(areaCode) ?? 0;
          const callIntensity = Math.max(0.08, calls / maxCalls);
          return {
            color:
              areaCode === selectedAreaCode
                ? "#ffffff"
                : layerMode === "surface"
                  ? "rgba(255,255,255,.32)"
                  : "rgba(255,255,255,.72)",
            weight: areaCode === selectedAreaCode ? 3 : layerMode === "surface" ? 0.65 : 1,
            fillColor:
              layerMode === "surface"
                ? "transparent"
                : layerMode === "surge"
                ? surgeColor(surgeScore)
                : layerMode === "calls"
                ? calls > 0
                  ? "#69439a"
                  : "#9da7ae"
                : heatColors[score] ?? "#b7c0c7",
            fillOpacity:
              layerMode === "surface"
                ? 0
                : layerMode === "surge"
                ? areaCode === selectedAreaCode ? 0.88 : 0.68
                : layerMode === "calls"
                ? areaCode === selectedAreaCode
                  ? 0.85
                  : 0.16 + callIntensity * 0.62
                : areaCode === selectedAreaCode
                  ? 0.78
                  : 0.55,
          };
        },
        onEachFeature: (feature, layer) => {
          const areaCode = String(feature.properties?.NTA2020 ?? "");
          const zone = zones.find((item) => item.code === areaCode);
          const score = zone?.score ?? 0;
          const calls = callCounts.get(areaCode) ?? 0;
          const surgeScore = surgeScores.get(areaCode) ?? 0;
          const tooltip =
            layerMode === "surface"
              ? `${zone?.name ?? areaCode} | Historical Landsat surface-heat exposure | HVI ${score}/5`
              : layerMode === "surge"
              ? `${zone?.name ?? areaCode} | Heat surge ${surgeScore}/100 | ${surgePeriod ? formatHour(surgePeriod.startTime) : "selected hour"}`
              : layerMode === "calls"
              ? `${zone?.name ?? areaCode} | ${Math.round(calls).toLocaleString()} associated ZIP ${callScope === "heat" ? "heat" : "total"} calls`
              : `${zone?.name ?? areaCode} | HVI ${score}/5 | ZIPs ${zone?.zips.join(", ") ?? "not listed"}`;
          layer.bindTooltip(tooltip, { sticky: true });
          layer.on("click", () => onSelectZone(areaCode));
        },
      });
      zoneLayer.addTo(overlay);
    }

    const focus = destination ?? base;
    const nearby = focus
      ? facilities.filter((facility) => {
          if (facility.kind === "hospital" && !showHospitals) return false;
          if (facility.kind === "ems" && !showEms) return false;
          return (
            haversineMiles(
              focus.lon,
              focus.lat,
              Number(facility.longitude),
              Number(facility.latitude),
            ) <= 5
          );
      })
      : [];
    const visibleFacilities = [
      ...nearby.filter((facility) => facility.kind === "hospital").sort((a, b) => haversineMiles(focus!.lon, focus!.lat, Number(a.longitude), Number(a.latitude)) - haversineMiles(focus!.lon, focus!.lat, Number(b.longitude), Number(b.latitude))).slice(0, 10),
      ...nearby.filter((facility) => facility.kind === "ems").sort((a, b) => haversineMiles(focus!.lon, focus!.lat, Number(a.longitude), Number(a.latitude)) - haversineMiles(focus!.lon, focus!.lat, Number(b.longitude), Number(b.latitude))).slice(0, 10),
    ];

    visibleFacilities.forEach((facility) => {
      const marker = L.marker(
        [Number(facility.latitude), Number(facility.longitude)],
        {
          icon: L.divIcon({
            className: "facility-marker-shell",
            html: `<span class="facility-marker ${facility.kind}">${facility.kind === "hospital" ? "H" : "+"}</span>`,
            iconSize: [26, 26],
            iconAnchor: [13, 13],
          }),
        },
      );
      const content = document.createElement("div");
      content.className = "facility-tooltip";
      const name = document.createElement("strong");
      name.textContent = facility.facname;
      const address = document.createElement("span");
      address.textContent = facility.address ?? facility.zipcode ?? "NYC";
      content.append(name, address);
      marker.bindTooltip(content, { direction: "top", offset: [0, -10] });
      marker.addTo(overlay);
    });

    const markerIcon = (kind: "base" | "destination") =>
      L.divIcon({
        className: "location-marker-shell",
        html: `<span class="location-marker ${kind}"><i></i></span>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });

    if (base) {
      L.marker([base.lat, base.lon], { icon: markerIcon("base"), zIndexOffset: 900 })
        .bindTooltip(`Operating base · ${base.label}`, { direction: "top" })
        .addTo(overlay);
    }
    if (destination) {
      L.marker([destination.lat, destination.lon], {
        icon: markerIcon("destination"),
        zIndexOffset: 1000,
      })
        .bindTooltip(`Dispatch destination · ${destination.label}`, { direction: "top" })
        .addTo(overlay);
    }
    if (base && destination) {
      L.polyline(
        [
          [base.lat, base.lon],
          [destination.lat, destination.lon],
        ],
        { color: "#24394b", weight: 3, dashArray: "7 8", opacity: 0.82 },
      ).addTo(overlay);
      map.fitBounds(
        L.latLngBounds(
          [base.lat, base.lon],
          [destination.lat, destination.lon],
        ),
        { padding: [72, 72], maxZoom: 14 },
      );
    } else if (focus) {
      map.setView([focus.lat, focus.lon], 13);
    }
    window.setTimeout(() => map.invalidateSize(), 80);
    return () => {
      if (renderTokenRef.current === renderToken) renderTokenRef.current += 1;
    };
  }, [
    base,
    callCounts,
    callScope,
    destination,
    facilities,
    layerMode,
    mapReady,
    onSelectZone,
    selectedAreaCode,
    showEms,
    showHospitals,
    surgePeriod,
    surgeScores,
    zones,
  ]);

  return (
    <>
      <div ref={containerRef} className="street-map" aria-label="Interactive NYC heat operations map" />
      {layerMode === "surface" && surfaceStatus !== "ready" && (
        <div className={`surface-layer-status ${surfaceStatus}`} role="status">
          {surfaceStatus === "error"
            ? "Surface heat layer unavailable — other map layers remain active"
            : "Loading fine-grain Landsat surface heat…"}
        </div>
      )}
    </>
  );
}

export default function AdvancedCodeRedDashboard() {
  const [activeSection, setActiveSection] = useState<DashboardSection>("operations");
  const [baseSessionActive, setBaseSessionActive] = useState(false);
  const [baseSessionSelection, setBaseSessionSelection] = useState("");
  const [hviRows, setHviRows] = useState<HviRow[]>([]);
  const [boundaries, setBoundaries] = useState<BoundaryFeature[]>([]);
  const [ntaZipRows, setNtaZipRows] = useState<NtaZipRow[]>([]);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [base, setBase] = useState<LocationPoint | null>(null);
  const [destination, setDestination] = useState<LocationPoint | null>(null);
  const [baseQuery, setBaseQuery] = useState("");
  const [destinationQuery, setDestinationQuery] = useState("");
  const [destinationAuto, setDestinationAuto] = useState(true);
  const [selectedZip, setSelectedZip] = useState("");
  const [selectedAreaCode, setSelectedAreaCode] = useState("");
  const [layerMode, setLayerMode] = useState<LayerMode>("hvi");
  const [showHospitals, setShowHospitals] = useState(true);
  const [showEms, setShowEms] = useState(true);
  const [hviUpdated] = useState("Apr 21, 2026");
  const [forecast, setForecast] = useState<ForecastPeriod[]>([]);
  const [forecastHourIndex, setForecastHourIndex] = useState(0);
  const [weatherUpdated, setWeatherUpdated] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<NwsAlert[]>([]);
  const [alertsUpdated, setAlertsUpdated] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState("2026-06-01");
  const [toDate, setToDate] = useState("2026-06-30");
  const [callScope, setCallScope] = useState<CallScope>("heat");
  const [history, setHistory] = useState<HistoryBundle>({ zips: [], days: [], boroughs: [] });
  const [regionalCallDays, setRegionalCallDays] = useState<RegionalCallDayRow[]>([]);
  const [regionalAllCallDays, setRegionalAllCallDays] = useState<RegionalCallDayRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [agentQuestion, setAgentQuestion] = useState("");
  const [agentMessages, setAgentMessages] = useState<AgentMessage[]>([
    {
      id: "agent-welcome",
      role: "agent",
      heading: "CodeRed Agent online",
      body: "Ask about the selected destination, 48-hour demand, live heat alerts, historical calls, nearby hospitals, or EMS support. Every response stays grounded in the public data currently loaded in this dashboard.",
      evidence: ["NYC HVI", "FDNY EMS history", "NWS forecast and alerts"],
    },
  ]);
  const [agentThinking, setAgentThinking] = useState(false);
  const agentMessageSequence = useRef(0);
  const agentMessagesRef = useRef<HTMLDivElement>(null);
  const [searching, setSearching] = useState<"base" | "destination" | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const syncSectionFromHash = () => {
      const hash = window.location.hash.replace("#", "");
      const section = (hash === "planner" ? "agent" : hash) as DashboardSection;
      if (dashboardSections.includes(section)) setActiveSection(section);
    };
    syncSectionFromHash();
    window.addEventListener("hashchange", syncSectionFromHash);
    return () => window.removeEventListener("hashchange", syncSectionFromHash);
  }, []);

  useEffect(() => {
    const thread = agentMessagesRef.current;
    if (thread) thread.scrollTo({ top: thread.scrollHeight, behavior: "smooth" });
  }, [agentMessages, agentThinking]);

  useEffect(() => {
    async function loadCoreData() {
      setLoading(true);
      try {
        const [hviResponse, topologyResponse, zipResponse, emsResponse, hospitalResponse] =
          await Promise.all([
            fetch(HVI_URL),
            fetch(NTA_TOPOLOGY_URL),
            fetch(NTA_ZIP_URL),
            fetch(EMS_FACILITY_URL).catch(() => null),
            fetch(HOSPITAL_FACILITY_URL).catch(() => null),
          ]);
        if (!hviResponse.ok || !topologyResponse.ok || !zipResponse.ok) {
          throw new Error("Core HVI map data unavailable");
        }
        const hvi = parseHviCsv(await hviResponse.text());
        const boundaryFeatures = topologyFeatures(await topologyResponse.json());
        const zipRows = (await zipResponse.json()) as NtaZipRow[];
        const emsRows = emsResponse?.ok ? ((await emsResponse.json()) as FacilityRow[]) : [];
        const hospitalRows = hospitalResponse?.ok
          ? ((await hospitalResponse.json()) as FacilityRow[])
          : [];
        const allFacilities = [
          ...cleanFacilities(emsRows, "ems"),
          ...cleanFacilities(hospitalRows, "hospital"),
        ];
        const hviMap = new Map(hvi.map((row) => [row.NTACode, Number(row.HVI_RANK)]));
        const zipMap = new Map(
          zipRows.map((row) => [row.NTACode, row.zipcode.split(",").map((zip) => zip.trim()).filter(Boolean)]),
        );
        const loadedZones: Zone[] = boundaryFeatures
          .map((feature) => {
            const zips = zipMap.get(feature.properties.NTA2020) ?? [];
            const zip = zips[0] ?? "";
            return {
              feature,
              code: feature.properties.NTA2020,
              name: feature.properties.GEONAME,
              zips,
              zip,
              score: hviMap.get(feature.properties.NTA2020) ?? 0,
              borough: boroughForZip(zip),
              center: featureCenter(feature),
            };
          })
          .filter((zone) => zone.score > 0);
        const initialBaseFacility =
          allFacilities.find(
            (facility) => facility.kind === "ems" && facility.facname.includes("BELVUE"),
          ) ?? allFacilities.find((facility) => facility.kind === "ems");
        setHviRows(hvi);
        setBoundaries(boundaryFeatures);
        setNtaZipRows(zipRows);
        setFacilities(allFacilities);
        const basePoint = initialBaseFacility
          ? locationFromFacility(initialBaseFacility)
          : { label: "Bellevue Hospital Center", lat: 40.7392, lon: -73.9753, zip: "10016", borough: "MANHATTAN" as Borough, source: "address" as const };
        const initialDestination = nearestZone(loadedZones, basePoint);
        setBase(basePoint);
        setBaseQuery(initialBaseFacility ? facilitySuggestion(initialBaseFacility) : basePoint.label);
        if (initialDestination) {
          const point = locationFromZone(initialDestination);
          setDestination(point);
          setDestinationQuery(point.label);
          setSelectedZip(initialDestination.zip);
          setSelectedAreaCode(initialDestination.code);
          setDestinationAuto(true);
        }
      } catch {
        setMessage("Official map data could not be loaded. Please retry shortly.");
        const fallbackBase: LocationPoint = {
          label: "Bellevue Hospital Center",
          lat: 40.7392,
          lon: -73.9753,
          zip: "10016",
          borough: "MANHATTAN",
          source: "address",
        };
        const fallbackDestination: LocationPoint = {
          label: "East Harlem, Manhattan",
          lat: 40.7967,
          lon: -73.9295,
          zip: "10035",
          borough: "MANHATTAN",
          source: "address",
        };
        setBase(fallbackBase);
        setBaseQuery(fallbackBase.label);
        setDestination(fallbackDestination);
        setDestinationQuery(fallbackDestination.label);
        setSelectedZip(fallbackDestination.zip ?? "");
        setDestinationAuto(true);
      } finally {
        setLoading(false);
      }
    }
    void loadCoreData();
  }, []);

  const hviByArea = useMemo(
    () => new Map(hviRows.map((row) => [row.NTACode, Number(row.HVI_RANK)])),
    [hviRows],
  );

  const zipsByArea = useMemo(
    () => new Map(
      ntaZipRows.map((row) => [row.NTACode, row.zipcode.split(",").map((zip) => zip.trim()).filter(Boolean)]),
    ),
    [ntaZipRows],
  );

  const zones = useMemo<Zone[]>(
    () =>
      boundaries
        .map((feature) => {
          const code = feature.properties.NTA2020;
          const zips = zipsByArea.get(code) ?? [];
          const zip = zips[0] ?? "";
          return {
            feature,
            code,
            name: feature.properties.GEONAME,
            zips,
            zip,
            score: hviByArea.get(code) ?? 0,
            borough: boroughForZip(zip),
            center: featureCenter(feature),
          };
        })
        .filter((zone) => zone.score > 0),
    [boundaries, hviByArea, zipsByArea],
  );

  const emsBases = useMemo(
    () => facilities
      .filter((facility) => facility.kind === "ems")
      .sort((a, b) => a.facname.localeCompare(b.facname)),
    [facilities],
  );

  useEffect(() => {
    if (!baseSessionSelection && emsBases.length) {
      const preferred = emsBases.find((facility) => facility.facname.includes("BELVUE")) ?? emsBases[0];
      setBaseSessionSelection(preferred.uid);
    }
  }, [baseSessionSelection, emsBases]);

  const selectedZone = useMemo(
    () =>
      zones.find((zone) => zone.code === selectedAreaCode) ??
      zones.find((zone) => zone.zips.includes(selectedZip)),
    [selectedAreaCode, selectedZip, zones],
  );

  const nearbyFacilities = useMemo(() => {
    if (!destination) return [];
    return facilities
      .map((facility) => ({
        ...facility,
        distance: haversineMiles(
          destination.lon,
          destination.lat,
          Number(facility.longitude),
          Number(facility.latitude),
        ),
      }))
      .filter((facility) => facility.distance <= 5)
      .sort((a, b) => a.distance - b.distance);
  }, [destination, facilities]);

  const zipCallCounts = useMemo(
    () => new Map(history.zips.map((row) => [row.zipcode, Number(row.calls)])),
    [history.zips],
  );

  const callCounts = useMemo(
    () => new Map(
      zones.map((zone) => [
        zone.code,
        zone.zips.reduce((sum, zip) => sum + (zipCallCounts.get(zip) ?? 0), 0),
      ]),
    ),
    [zipCallCounts, zones],
  );

  const selectedForecast = forecast[Math.min(forecastHourIndex, Math.max(0, forecast.length - 1))];

  const surgeScores = useMemo(() => {
    const maxCalls = Math.max(1, ...callCounts.values());
    const temperatureF = selectedForecast
      ? selectedForecast.temperatureUnit === "C"
        ? selectedForecast.temperature * 1.8 + 32
        : selectedForecast.temperature
      : 70;
    const humidity = selectedForecast?.relativeHumidity?.value ?? 40;
    const weatherFactor = selectedForecast
      ? Math.min(1, Math.max(0, (temperatureF - 72) / 28)) * 0.72 +
        Math.min(1, Math.max(0, (humidity - 35) / 65)) * 0.28
      : 0;
    return new Map(
      zones.map((zone) => {
        const hviFactor = zone.score / 5;
        const callFactor = (callCounts.get(zone.code) ?? 0) / maxCalls;
        const score = Math.round(hviFactor * 45 + callFactor * 35 + weatherFactor * 20);
        return [zone.code, Math.min(100, score)];
      }),
    );
  }, [callCounts, selectedForecast, zones]);

  const surgeLeaders = useMemo(
    () => [...surgeScores.entries()].sort((a, b) => b[1] - a[1]),
    [surgeScores],
  );

  const priorityRows = useMemo(() => {
    const maxCalls = Math.max(1, ...callCounts.values());
    return zones
      .map((zone) => {
        const calls = callCounts.get(zone.code) ?? 0;
        return {
          code: zone.code,
          name: zone.name,
          zip: zone.zips.join(", "),
          calls,
          hvi: zone.score,
          priority: (zone.score / 5) * 60 + (calls / maxCalls) * 40,
        };
      })
      .filter((row) => row.hvi > 0)
      .sort((a, b) => b.priority - a.priority);
  }, [callCounts, zones]);

  const localPriorityRows = useMemo(() => {
    if (!destination) return priorityRows;
    const nearbyCodes = new Set(
      [...zones]
        .sort(
          (a, b) =>
            haversineMiles(destination.lon, destination.lat, a.center[0], a.center[1]) -
            haversineMiles(destination.lon, destination.lat, b.center[0], b.center[1]),
        )
        .slice(0, 18)
        .map((zone) => zone.code),
    );
    return priorityRows.filter((row) => nearbyCodes.has(row.code));
  }, [destination, priorityRows, zones]);

  const forecastSeries = useMemo<ForecastChartPoint[]>(() => {
    const maxCalls = Math.max(1, ...callCounts.values());
    const hviFactor = (selectedZone?.score ?? 0) / 5;
    const callFactor = selectedZone
      ? (callCounts.get(selectedZone.code) ?? 0) / maxCalls
      : 0;
    return forecast.slice(0, 6).map((period) => {
      const temperature = period.temperatureUnit === "C"
        ? Math.round(period.temperature * 1.8 + 32)
        : period.temperature;
      const humidity = period.relativeHumidity?.value ?? null;
      const weatherFactor = Math.min(1, Math.max(0, (temperature - 72) / 28)) * 0.72 +
        Math.min(1, Math.max(0, ((humidity ?? 40) - 35) / 65)) * 0.28;
      return {
        label: formatHour(period.startTime),
        temperature,
        humidity,
        risk: Math.min(100, Math.round(hviFactor * 45 + callFactor * 35 + weatherFactor * 20)),
      };
    });
  }, [callCounts, forecast, selectedZone]);

  const callTrend = useMemo(() => {
    const formatter = new Intl.DateTimeFormat("en-US", {
      month: "numeric",
      day: "numeric",
      timeZone: "America/New_York",
    });
    const byDay = new Map<string, number>();
    const activeZipCount = Math.max(
      1,
      new Set(regionalCallDays.map((row) => row.zipcode)).size,
    );
    const zipNormalization = Math.sqrt(Math.min(6, activeZipCount));
    regionalCallDays.forEach((row) => {
      const sharingNeighborhoods = Math.max(
        1,
        zones.filter((zone) => zone.zips.includes(row.zipcode)).length,
      );
      byDay.set(
        row.day,
        (byDay.get(row.day) ?? 0) + Number(row.calls) / sharingNeighborhoods / zipNormalization,
      );
    });
    return [...byDay.entries()]
      .sort((a, b) => new Date(a[0]).getTime() - new Date(b[0]).getTime())
      .slice(-12)
      .map(([day, calls]) => ({
        label: formatter.format(new Date(day)),
        calls,
      }));
  }, [regionalCallDays, zones]);

  const localHviSeries = useMemo(() => {
    if (!destination) return [];
    return [...zones]
      .sort(
        (a, b) =>
          haversineMiles(destination.lon, destination.lat, a.center[0], a.center[1]) -
          haversineMiles(destination.lon, destination.lat, b.center[0], b.center[1]),
      )
      .slice(0, 6)
      .map((zone) => zone.score);
  }, [destination, zones]);

  const riskBaselines = useMemo(() => {
    const periodDays = inclusiveDays(fromDate, toDate);
    const activeZipCount = Math.max(
      1,
      new Set(regionalAllCallDays.map((row) => row.zipcode)).size,
    );
    const zipNormalization = Math.sqrt(Math.min(6, activeZipCount));
    const allocatedRows = regionalAllCallDays.map((row) => {
      const sharingNeighborhoods = Math.max(
        1,
        zones.filter((zone) => zone.zips.includes(row.zipcode)).length,
      );
      return {
        day: row.day,
        calls: Number(row.calls) / sharingNeighborhoods / zipNormalization,
      };
    });
    const historicalDaily = allocatedRows.reduce((sum, row) => sum + row.calls, 0) / periodDays;
    const recentDays = Math.min(7, periodDays);
    const recentStart = new Date(`${toDate}T12:00:00`);
    recentStart.setDate(recentStart.getDate() - (recentDays - 1));
    const recentTotal = allocatedRows
      .filter((row) => new Date(row.day).getTime() >= recentStart.getTime())
      .reduce((sum, row) => sum + row.calls, 0);
    const rawRecentDaily = recentTotal / recentDays;
    const recentDaily = historicalDaily
      ? Math.min(historicalDaily * 1.3, Math.max(historicalDaily * 0.7, rawRecentDaily))
      : rawRecentDaily;
    return {
      historicalDaily,
      recentDaily,
      blendedDaily: recentDaily * 0.6 + historicalDaily * 0.4,
    };
  }, [fromDate, regionalAllCallDays, toDate, zones]);

  const riskBaselineDaily = riskBaselines.blendedDaily;

  const riskWindows = useMemo<RiskWindow[]>(() => {
    const periods = forecast.slice(0, 48);
    if (!periods.length || !selectedZone || !riskBaselineDaily) return [];
    const windows: RiskWindow[] = [];
    for (let index = 0; index < periods.length; index += 6) {
      const block = periods.slice(index, index + 6);
      if (!block.length) continue;
      const temperatures = block.map(fahrenheit);
      const humidities = block.map((period) => period.relativeHumidity?.value ?? 45);
      const heatIndices = block.map((period, periodIndex) =>
        heatIndexF(temperatures[periodIndex], humidities[periodIndex]),
      );
      const temperature = Math.max(...temperatures);
      const heatIndex = Math.max(...heatIndices);
      const humidity = Math.round(
        humidities.reduce((sum, value) => sum + value, 0) / humidities.length,
      );
      const midpointHour = Number(
        new Intl.DateTimeFormat("en-US", {
          hour: "numeric",
          hour12: false,
          timeZone: "America/New_York",
        }).format(new Date(block[Math.floor(block.length / 2)].startTime)),
      ) % 24;
      const diurnalFactor = midpointHour < 6
        ? 0.68
        : midpointHour < 12
          ? 0.92
          : midpointHour < 18
            ? 1.22
            : 1.18;
      const localDay = new Intl.DateTimeFormat("en-US", {
        weekday: "short",
        timeZone: "America/New_York",
      }).format(new Date(block[0].startTime));
      const weekendFactor = localDay === "Sat" || localDay === "Sun" ? 1.03 : 1;
      const heatStress = Math.min(1, Math.max(0, (heatIndex - 82) / 24));
      const humidityStress = Math.min(1, Math.max(0, (humidity - 60) / 35));
      const hviHeatSensitivity = 0.8 + (selectedZone.score / 5) * 0.25;
      const heatUplift = Math.min(
        0.18,
        heatStress * 0.13 * hviHeatSensitivity + humidityStress * 0.02 + (alerts.length ? 0.03 : 0),
      );
      const predictedCalls =
        (riskBaselineDaily / 4) * diurnalFactor * weekendFactor * (1 + heatUplift);
      const recentRatio = riskBaselines.historicalDaily
        ? riskBaselines.recentDaily / riskBaselines.historicalDaily
        : 1;
      const score = Math.min(
        100,
        Math.round(
          10 +
          (selectedZone.score / 5) * 20 +
          heatStress * 35 +
          humidityStress * 10 +
          Math.min(1, Math.max(0, (recentRatio - 0.85) / 0.45)) * 15 +
          (alerts.length ? 10 : 0),
        ),
      );
      const level: RiskWindow["level"] = score >= 75
        ? "High"
        : score >= 58
          ? "Elevated"
          : score >= 40
            ? "Guarded"
            : "Routine";
      const uncertainty = Math.max(1, Math.sqrt(predictedCalls) * 1.1 + predictedCalls * 0.08);
      windows.push({
        label: formatForecastWindow(block[0].startTime),
        startTime: block[0].startTime,
        temperature,
        heatIndex,
        humidity,
        predictedCalls,
        lowerCalls: Math.max(0, Math.round(predictedCalls - uncertainty)),
        upperCalls: Math.max(1, Math.round(predictedCalls + uncertainty)),
        heatUplift: Math.round(heatUplift * 100),
        score,
        level,
      });
    }
    return windows;
  }, [alerts.length, forecast, riskBaselineDaily, riskBaselines.historicalDaily, riskBaselines.recentDaily, selectedZone]);

  useEffect(() => {
    if (!selectedZone || !fromDate || !toDate || fromDate > toDate) {
      return;
    }
    let cancelled = false;
    void Promise.all([
      fetchRegionalEmsTrend(fromDate, toDate, callScope, selectedZone.zips),
      fetchRegionalEmsTrend(fromDate, toDate, "all", selectedZone.zips),
    ])
      .then(([scopeRows, allRows]) => {
        if (!cancelled) {
          setRegionalCallDays(scopeRows);
          setRegionalAllCallDays(allRows);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRegionalCallDays([]);
          setRegionalAllCallDays([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [callScope, fromDate, selectedZone, toDate]);

  useEffect(() => {
    if (!destination) return;
    let cancelled = false;

    async function loadHourlyWeather() {
      try {
        const pointResponse = await fetch(
          `https://api.weather.gov/points/${destination!.lat.toFixed(4)},${destination!.lon.toFixed(4)}`,
          { headers: { Accept: "application/geo+json" } },
        );
        if (!pointResponse.ok) return;
        const pointData = (await pointResponse.json()) as {
          properties?: { forecastHourly?: string };
        };
        if (!pointData.properties?.forecastHourly) return;
        const forecastResponse = await fetch(pointData.properties.forecastHourly, {
          headers: { Accept: "application/geo+json" },
        });
        if (!forecastResponse.ok) return;
        const data = (await forecastResponse.json()) as {
          properties?: { periods?: ForecastPeriod[]; updated?: string };
        };
        if (!cancelled) {
          setForecast(data.properties?.periods?.slice(0, 48) ?? []);
          setForecastHourIndex(0);
          setWeatherUpdated(data.properties?.updated ?? new Date().toISOString());
        }
      } catch {
        if (!cancelled) setForecast([]);
      }
    }

    void loadHourlyWeather();
    const timer = setInterval(() => void loadHourlyWeather(), 60 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [destination]);

  useEffect(() => {
    if (!destination) return;
    let cancelled = false;

    async function loadAlerts() {
      try {
        const response = await fetch(
          `https://api.weather.gov/alerts/active?point=${destination!.lat.toFixed(4)},${destination!.lon.toFixed(4)}`,
          { headers: { Accept: "application/geo+json" } },
        );
        if (!response.ok) return;
        const data = (await response.json()) as { features?: NwsAlert[] };
        const heatAlerts = (data.features ?? []).filter((alert) =>
          /heat|excessive temperature/i.test(
            `${alert.properties?.event ?? ""} ${alert.properties?.headline ?? ""}`,
          ),
        );
        if (!cancelled) {
          setAlerts(heatAlerts);
          setAlertsUpdated(new Date().toISOString());
        }
      } catch {
        // Keep the last successful alert state during a transient NWS failure.
      }
    }

    void loadAlerts();
    const timer = setInterval(() => void loadAlerts(), 10 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [destination]);

  useEffect(() => {
    let cancelled = false;
    void fetchEmsHistory("2026-06-01", "2026-06-30", "heat")
      .then((result) => {
        if (!cancelled) {
          setHistory(result);
          setHistoryError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setHistoryError("Historical EMS aggregates could not be loaded.");
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function analyzeHistory(event?: FormEvent) {
    event?.preventDefault();
    if (!fromDate || !toDate || fromDate > toDate) {
      setHistoryError("Choose a valid start and end date.");
      return;
    }
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const result = await fetchEmsHistory(fromDate, toDate, callScope);
      setHistory(result);
      setLayerMode("calls");
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "History could not be loaded.");
    } finally {
      setHistoryLoading(false);
    }
  }

  function createAgentAnswer(question: string): AgentAnswer {
    const normalized = question.toLowerCase();
    const asks = (...terms: string[]) => terms.some((term) => normalized.includes(term));
    const topPriority = localPriorityRows[0];
    const topZip = history.zips[0];
    const topDay = history.days[0];
    const topBorough = history.boroughs[0];
    const nearestHospital = nearbyFacilities.find((facility) => facility.kind === "hospital");
    const nearestEms = nearbyFacilities.find((facility) => facility.kind === "ems");
    const warmestHour = [...forecast].sort((a, b) => b.temperature - a.temperature)[0];
    const activeHeatAlert = alerts[0];
    const topSurge = surgeLeaders.find(([code]) =>
      localPriorityRows.some((row) => row.code === code),
    );
    const topSurgeArea = topSurge ? zones.find((zone) => zone.code === topSurge[0]) : undefined;
    const selectedSurge = selectedZone ? surgeScores.get(selectedZone.code) : undefined;
    const currentRiskWindow = riskWindows[0];
    const peakRiskWindow = [...riskWindows].sort((a, b) => b.score - a.score)[0];
    const periodLabel = `${fromDate} through ${toDate}`;
    const projectedTotal = Math.round(
      riskWindows.reduce((sum, window) => sum + window.predictedCalls, 0),
    );
    const hospitalCount = nearbyFacilities.filter((facility) => facility.kind === "hospital").length;
    const emsCount = nearbyFacilities.filter((facility) => facility.kind === "ems").length;

    if (asks("hello", "hi ", "hey", "good morning", "good afternoon", "good evening")) {
      return {
        heading: "CodeRed Agent ready",
        body: `I am monitoring ${selectedZone?.name ?? destination?.label ?? "the selected response area"}. Ask me about projected EMS demand, the highest-risk nearby area, current weather, heat alerts, historical calls, hospitals, EMS bases, or how the model reached its estimate.`,
        evidence: ["Current dashboard selection", "Live public-data context"],
      };
    }

    if (asks("what can you do", "help", "example question", "how do i use")) {
      return {
        heading: "Ask an operational question",
        body: "I can summarize the selected address, compare nearby heat risk, explain the 48-hour call estimate, identify the warmest forecast period, check NWS heat alerts, review historical EMS patterns, and locate mapped hospitals or EMS bases. I do not assign units, choose routes, or replace dispatch protocols.",
        evidence: ["NYC HVI", "FDNY EMS history", "NWS forecast and alerts", "NYC Facilities Database"],
      };
    }

    if (asks("ontology", "relationship", "connected object", "why prioritized", "why it matters operationally")) {
      return {
        heading: "How the operational ontology works",
        body: `CodeRed represents ${selectedZone?.name ?? destination?.label ?? "the selected response area"} as a connected set of operational objects: forecast conditions and active alerts affect a neighborhood; its HVI and recent call history inform the demand estimate; the operating base covers that area; and mapped hospitals are potential receiving-facility context. Selecting an object exposes its fields, source, freshness, and relationships. The action queue is advisory and requires EMS supervisor confirmation—CodeRed does not assign units or make autonomous dispatch decisions.`,
        evidence: ["NWS forecast and alerts", "NYC HVI", "FDNY EMS history", "NYC Facilities Database"],
      };
    }

    if (asks("source", "where does the data", "data are you using", "data do you use")) {
      return {
        heading: "Connected public data",
        body: "CodeRed uses the NYC Heat Vulnerability Index, FDNY EMS Incident Dispatch aggregates, the National Weather Service hourly forecast and active-alert feeds, NYC Facilities Database locations, and NYC Planning GeoSearch. The 48-hour volume is a transparent derived estimate built from those inputs.",
        evidence: ["NYC DOHMH HVI", "NYC Open Data", "api.weather.gov", "NYC Planning GeoSearch"],
      };
    }

    if (asks("route", "traffic", "drive", "eta", "fastest way")) {
      return {
        heading: "Routing is outside this dashboard",
        body: `CodeRed can show the selected destination and nearby facilities, but it does not ingest live traffic, calculate ETAs, or recommend an emergency route. Use the agency-approved CAD and navigation workflow for routing to ${destination?.label ?? "the destination"}.`,
        evidence: ["No live traffic feed", "No CAD or unit-status connection"],
      };
    }

    if (asks("48", "volume", "demand", "how many", "expected calls", "call forecast", "tomorrow")) {
      return {
        heading: peakRiskWindow ? `Peak modeled pressure: ${peakRiskWindow.label}` : "Risk model is still loading",
        body: peakRiskWindow && currentRiskWindow
          ? `CodeRed projects approximately ${projectedTotal.toLocaleString()} local EMS calls across the next 48 hours for ${selectedZone?.name ?? "the selected area"}. The peak six-hour window is ${peakRiskWindow.label} at ${peakRiskWindow.score}/100, with a ${peakRiskWindow.lowerCalls}–${peakRiskWindow.upperCalls} call range and ${peakRiskWindow.heatIndex}°F heat index. This is a directional scenario estimate, not a validated dispatch forecast.`
          : "Select a destination and wait for both the NWS forecast and regional EMS history to load.",
        evidence: ["FDNY EMS last 7 days in range", "FDNY EMS selected-period history", "NWS 48-hour forecast", "NYC HVI"],
      };
    }

    if (asks("affected", "risk", "position", "surge", "priority", "worst", "highest", "prepare", "concern")) {
      if (topSurge && selectedForecast) {
        return {
          heading: `${topSurgeArea?.name ?? "The leading neighborhood"} leads the ${formatHour(selectedForecast.startTime)} surge view`,
          body: `Its relative Heat Surge Score is ${topSurge[1]}/100 for the selected hour. The score blends HVI (45%), the current historical EMS date-range concentration (35%), and the destination's NWS temperature and humidity forecast (20%). It is a planning index, not an incident prediction or dispatch recommendation.`,
          evidence: ["NYC HVI baseline", "FDNY EMS historical aggregates", "NWS hourly forecast"],
        };
      }
      if (!topPriority) {
        return {
          heading: "More history is needed",
          body: "Run the historical EMS analysis first. I will combine HVI rank with observed call concentration as a planning signal.",
          evidence: ["NYC HVI baseline", "FDNY EMS incident aggregates"],
        };
      }
      return {
        heading: `Review ${topPriority.name} first`,
        body: `For ${periodLabel}, ${topPriority.name} has the strongest combined planning signal in this view: HVI ${topPriority.hvi}/5 and ${Math.round(topPriority.calls).toLocaleString()} associated-ZIP ${callScope === "heat" ? "heat-related" : "total"} EMS calls. This is a prioritization cue, not a prediction of the next incident.`,
        evidence: ["NYC HVI baseline", "FDNY EMS call counts by ZIP", "Composite score shown in CodeRed"],
      };
    }

    if (asks("alert", "warning", "advisory", "emergency declaration")) {
      return {
        heading: activeHeatAlert?.properties?.event ?? "No active NWS heat alert",
        body: activeHeatAlert
          ? `${activeHeatAlert.properties?.headline ?? "A heat alert applies to the selected destination."} It currently expires ${formatDateTime(activeHeatAlert.properties?.expires)}. Continue to verify through normal agency channels.`
          : `No active heat-specific NWS alert was returned for ${destination?.label ?? "the selected destination"} at the last check${alertsUpdated ? ` (${formatDateTime(alertsUpdated)})` : ""}.`,
        evidence: ["National Weather Service active alerts", "Destination coordinates", "Refreshed every 10 minutes"],
      };
    }

    if (asks("call", "past", "date", "history", "historical", "incident")) {
      if (!topZip || !topDay || !topBorough) {
        return {
          heading: "No incidents in the selected range",
          body: "Try a wider historical date range or switch from heat calls to all EMS calls.",
          evidence: ["FDNY EMS Incident Dispatch Data"],
        };
      }
      return {
        heading: `ZIP ${topZip.zipcode} recorded the most calls`,
        body: `Between ${fromDate} and ${toDate}, ZIP ${topZip.zipcode} recorded ${Number(topZip.calls).toLocaleString()} ${callScope === "heat" ? "heat-related" : "total"} EMS calls. ${topBorough.borough} led the borough totals, and ${new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }).format(new Date(topDay.day))} was the highest-call day in the selected period.`,
        evidence: ["FDNY EMS Incident Dispatch Data", "ZIP-level aggregates; exact addresses are suppressed"],
      };
    }

    if (asks("nearest support", "nearby support")) {
      return {
        heading: nearestHospital?.facname ?? nearestEms?.facname ?? "No mapped support within five miles",
        body: `${nearestHospital ? `${nearestHospital.facname} is the nearest mapped hospital at approximately ${nearestHospital.distance.toFixed(1)} miles. ` : "No mapped hospital was found within five miles. "}${nearestEms ? `${nearestEms.facname} is the nearest mapped EMS base at approximately ${nearestEms.distance.toFixed(1)} miles.` : "No mapped EMS base was found within five miles."} Distances are straight-line and do not reflect traffic, capability, or availability.`,
        evidence: ["NYC Facilities Database", "Straight-line distance"],
      };
    }

    if (asks("hospital", "emergency room", "emergency department", "er near")) {
      return {
        heading: nearestHospital ? nearestHospital.facname : "No hospital found within five miles",
        body: nearestHospital
          ? `${nearestHospital.facname} is approximately ${nearestHospital.distance.toFixed(1)} miles straight-line from the dispatch destination at ${nearestHospital.address ?? nearestHospital.zipcode ?? "its mapped facility location"}. Confirm destination capability and routing through normal dispatch systems.`
          : "Change the destination or widen the operational search in your dispatch system.",
        evidence: ["NYC Facilities Database", "Straight-line distance; not travel time"],
      };
    }

    if (asks("ems", "base", "unit", "station", "rescue squad")) {
      return {
        heading: nearestEms ? nearestEms.facname : "No EMS base found within five miles",
        body: nearestEms
          ? `${nearestEms.facname} is approximately ${nearestEms.distance.toFixed(1)} miles straight-line from the selected destination. CodeRed does not know current unit availability or assignment status.`
          : "Change the destination to inspect mapped EMS facilities in another area.",
        evidence: ["NYC Facilities Database", "No unit-availability feed"],
      };
    }

    if (asks("weather", "hour", "temperature", "heat now", "humidity", "hot", "rain", "forecast")) {
      return {
        heading: warmestHour ? `48-hour peak: ${warmestHour.temperature}°${warmestHour.temperatureUnit}` : "Hourly forecast unavailable",
        body: warmestHour
          ? `The warmest hour in the current 48-hour destination forecast is ${formatForecastWindow(warmestHour.startTime)} at ${warmestHour.temperature}°${warmestHour.temperatureUnit}, with ${warmestHour.relativeHumidity?.value == null ? "humidity unavailable" : `${Math.round(warmestHour.relativeHumidity.value)}% relative humidity`}. Review updates each hour during operations.`
          : "The NWS feed is not currently returning hourly periods for this destination.",
        evidence: ["National Weather Service hourly forecast", "Destination coordinates"],
      };
    }

    if (asks("model", "calculate", "method", "why this number", "confidence", "accurate")) {
      return {
        heading: "How the 48-hour estimate is calculated",
        body: `The model starts with ${riskBaselines.recentDaily.toFixed(1)} calls/day from the last seven days in the selected range and ${riskBaselines.historicalDaily.toFixed(1)} calls/day across the full period. It blends them 60/40, normalizes overlapping ZIP geography, and then makes bounded adjustments for the NWS heat index, humidity, time of day, weekends, active alerts, and HVI ${selectedZone?.score ?? "unavailable"}/5. It is directional and has not been validated for live dispatch.`,
        evidence: ["FDNY EMS recent and historical aggregates", "NWS hourly forecast", "NYC HVI", "Transparent CodeRed formula"],
      };
    }

    if (asks("where", "location", "address", "destination", "area", "neighborhood")) {
      return {
        heading: selectedZone?.name ?? destination?.label ?? "No destination selected",
        body: `The active dispatch destination is ${destination?.label ?? "not selected"}. It maps to ${selectedZone?.name ?? "an unmapped HVI neighborhood"}${selectedZone ? ` with HVI ${selectedZone.score}/5` : ""}. The current view includes ${hospitalCount} mapped hospitals and ${emsCount} EMS bases within five miles.`,
        evidence: ["NYC Planning GeoSearch", "NYC HVI geography", "NYC Facilities Database"],
      };
    }

    return {
      heading: `${selectedZone?.name ?? destination?.label ?? "Selected area"} operational brief`,
      body: `For your question — “${question.slice(0, 120)}${question.length > 120 ? "…" : ""}” — the current dashboard shows HVI ${selectedZone?.score ?? "unavailable"}/5, a selected-hour risk score of ${selectedSurge ?? "unavailable"}/100, ${riskWindows.length ? `${projectedTotal.toLocaleString()} modeled local EMS calls over 48 hours` : "a demand model still loading"}, and ${activeHeatAlert?.properties?.event ?? "no active NWS heat alert"}. ${peakRiskWindow ? `The highest modeled window is ${peakRiskWindow.label} at ${peakRiskWindow.score}/100.` : ""} Ask a follow-up about demand, risk, weather, alerts, call history, hospitals, EMS bases, or model inputs.`,
      evidence: ["Current CodeRed destination", "NYC HVI", "FDNY EMS history", "NWS forecast and alerts"],
    };
  }

  function askAgent(question: string) {
    const trimmed = question.trim();
    if (!trimmed || agentThinking) return;
    const answer = createAgentAnswer(trimmed);
    agentMessageSequence.current += 1;
    const messageId = `message-${agentMessageSequence.current}`;
    setAgentMessages((messages) => {
      return [...messages, { id: `${messageId}-user`, role: "user", body: trimmed }];
    });
    setAgentQuestion("");
    setAgentThinking(true);
    window.setTimeout(() => {
      setAgentMessages((messages) => [
        ...messages,
        { id: `${messageId}-agent`, role: "agent", ...answer },
      ]);
      setAgentThinking(false);
    }, 550);
  }

  function submitAgent(event: FormEvent) {
    event.preventDefault();
    askAgent(agentQuestion);
  }

  const resetRegionalFeeds = useCallback(() => {
    setForecast([]);
    setForecastHourIndex(0);
    setWeatherUpdated(null);
    setAlerts([]);
    setAlertsUpdated(null);
    setRegionalCallDays([]);
    setRegionalAllCallDays([]);
  }, []);

  function activateBaseSession(event: FormEvent) {
    event.preventDefault();
    const selectedBase = emsBases.find((facility) => facility.uid === baseSessionSelection);
    if (!selectedBase) {
      setMessage("Choose an operating base before opening the command center.");
      return;
    }
    const point = locationFromFacility(selectedBase);
    const zone = nearestZone(zones, point);
    setBase(point);
    setBaseQuery(facilitySuggestion(selectedBase));
    resetRegionalFeeds();
    if (zone) {
      const nearestPoint = locationFromZone(zone);
      setDestination(nearestPoint);
      setDestinationQuery(nearestPoint.label);
      setSelectedAreaCode(zone.code);
      setSelectedZip(zone.zip);
      setDestinationAuto(true);
    }
    setAgentMessages([{
      id: `agent-base-${selectedBase.uid}`,
      role: "agent",
      heading: "Base ontology synchronized",
      body: `CodeRed is now scoped to ${selectedBase.facname}. Ask about the base catchment, destination risk, 48-hour demand, active alerts, historical calls, or nearby receiving facilities.`,
      evidence: ["Selected operating base", "NYC HVI", "FDNY EMS history", "NWS forecast and alerts"],
    }]);
    setActiveSection("map");
    window.history.replaceState(null, "", "#map");
    setMessage(`Base session opened for ${selectedBase.facname}.`);
    setBaseSessionActive(true);
    window.scrollTo({ top: 0 });
  }

  function endBaseSession() {
    setBaseSessionActive(false);
    setActiveSection("operations");
    setAgentQuestion("");
    setMessage(null);
    window.history.replaceState(null, "", "#access");
    window.scrollTo({ top: 0 });
  }

  async function resolveSearch(kind: "base" | "destination") {
    const query = (kind === "base" ? baseQuery : destinationQuery).trim();
    if (!query) return;
    setSearching(kind);
    setMessage(null);
    try {
      const facility = findFacilityMatch(query, facilities);
      let point: LocationPoint | undefined;
      if (facility) {
        point = locationFromFacility(facility);
      } else if (/^\d{5}$/.test(query)) {
        const zone = zones.find((item) => item.zips.includes(query));
        if (zone) point = locationFromZone(zone);
      } else {
        const zone = zones.find(
          (item) => item.name.toLowerCase() === query.toLowerCase(),
        );
        if (zone) point = locationFromZone(zone);
      }
      if (!point) {
        const response = await fetch(
          `https://geosearch.planninglabs.nyc/v2/search?text=${encodeURIComponent(query)}`,
        );
        if (!response.ok) throw new Error("Address search unavailable");
        const data = (await response.json()) as {
          features?: Array<{
            geometry: { coordinates: [number, number] };
            properties: { label?: string; borough?: string; postalcode?: string };
          }>;
        };
        const result = data.features?.[0];
        if (!result) throw new Error("No NYC match found");
        point = {
          label: result.properties.label ?? query,
          lon: result.geometry.coordinates[0],
          lat: result.geometry.coordinates[1],
          zip: result.properties.postalcode,
          borough: normalizeBorough(result.properties.borough),
          source: "address",
        };
      }
      if (kind === "base") {
        setBase(point);
        setBaseQuery(point.label);
        const nearest = nearestZone(zones, point);
        if (nearest) {
          const nearestPoint = locationFromZone(nearest);
          resetRegionalFeeds();
          setDestination(nearestPoint);
          setDestinationQuery(nearestPoint.label);
          setSelectedAreaCode(nearest.code);
          setSelectedZip(nearest.zip);
          setDestinationAuto(true);
          setMessage("Operating base and nearest response area updated across all dashboard sections.");
        }
      } else {
        const zone =
          (point.zip ? zones.find((item) => item.zips.includes(point.zip!)) : undefined) ??
          (point ? nearestZone(zones, point) : undefined);
        resetRegionalFeeds();
        setDestination(point);
        setDestinationQuery(point.label);
        setDestinationAuto(false);
        if (zone) {
          setSelectedAreaCode(zone.code);
          setSelectedZip(point.zip ?? zone.zip);
        }
        setMessage("Destination updated across Operations, Dispatch Map, and Risk Assessment.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Location could not be resolved");
    } finally {
      setSearching(null);
    }
  }

  function handleSearch(event: FormEvent, kind: "base" | "destination") {
    event.preventDefault();
    void resolveSearch(kind);
  }

  const selectZone = useCallback((areaCode: string) => {
    const zone = zones.find((item) => item.code === areaCode);
    if (!zone) return;
    const point = locationFromZone(zone);
    resetRegionalFeeds();
    setSelectedZip(zone.zip);
    setSelectedAreaCode(zone.code);
    setDestination(point);
    setDestinationQuery(point.label);
    setDestinationAuto(false);
    setMessage("Destination updated across Operations, Dispatch Map, and Risk Assessment.");
  }, [resetRegionalFeeds, zones]);

  const autoSelectNearestDestination = useCallback(() => {
    if (!base) return;
    const zone = nearestZone(zones, base);
    if (!zone) return;
    const point = locationFromZone(zone);
    resetRegionalFeeds();
    setSelectedZip(zone.zip);
    setSelectedAreaCode(zone.code);
    setDestination(point);
    setDestinationQuery(point.label);
    setDestinationAuto(true);
    setMessage("Nearest response area updated across all dashboard sections.");
  }, [base, resetRegionalFeeds, zones]);

  const openSection = useCallback((section: DashboardSection) => {
    setActiveSection(section);
    window.history.replaceState(null, "", `#${section}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const ontologyRiskWindow = riskWindows[0];
  const ontologyPeakWindow = [...riskWindows].sort((a, b) => b.score - a.score)[0];
  const ontologyHospital = nearbyFacilities.find((facility) => facility.kind === "hospital");
  const ontologyCurrentForecast = forecast[0];
  const ontologyForecastTemperature = ontologyCurrentForecast
    ? fahrenheit(ontologyCurrentForecast)
    : null;
  const ontologyProjectedTotal = Math.round(
    riskWindows.reduce((sum, window) => sum + window.predictedCalls, 0),
  );
  const ontologyLowerTotal = riskWindows.reduce((sum, window) => sum + window.lowerCalls, 0);
  const ontologyUpperTotal = riskWindows.reduce((sum, window) => sum + window.upperCalls, 0);
  const ontologySelectedCalls = selectedZone
    ? Math.round(callCounts.get(selectedZone.code) ?? 0)
    : 0;
  const ontologyBaseDistance = base && destination
    ? haversineMiles(base.lon, base.lat, destination.lon, destination.lat)
    : null;
  const ontologyRiskStatus: OntologyStatus = !ontologyRiskWindow
    ? "unknown"
    : ontologyRiskWindow.score >= 75
      ? "critical"
      : ontologyRiskWindow.score >= 58
        ? "elevated"
        : ontologyRiskWindow.score >= 40
          ? "watch"
          : "normal";
  const ontologyHviStatus: OntologyStatus = !selectedZone
    ? "unknown"
    : selectedZone.score >= 5
      ? "critical"
      : selectedZone.score >= 4
        ? "elevated"
        : selectedZone.score >= 3
          ? "watch"
          : "normal";
  const ontologyWeatherStatus: OntologyStatus = ontologyForecastTemperature == null
    ? "unknown"
    : ontologyForecastTemperature >= 100
      ? "critical"
      : ontologyForecastTemperature >= 95
        ? "elevated"
        : ontologyForecastTemperature >= 88
          ? "watch"
          : "normal";
  const ontologyHistoryRatio = riskBaselines.historicalDaily
    ? riskBaselines.recentDaily / riskBaselines.historicalDaily
    : 1;
  const ontologyHistoryStatus: OntologyStatus = !riskBaselines.historicalDaily
    ? "unknown"
    : ontologyHistoryRatio >= 1.18
      ? "elevated"
      : ontologyHistoryRatio >= 1.06
        ? "watch"
        : "normal";
  const ontologyAlertStatus: OntologyStatus = !alertsUpdated
    ? "unknown"
    : alerts.length
      ? /extreme|severe/i.test(alerts[0]?.properties?.severity ?? "")
        ? "critical"
        : "elevated"
      : "normal";
  const ontologyLocationLabel = selectedZone?.name ?? destination?.label ?? "Selected response area";

  const ontologyObjects: OntologyObject[] = [
    {
      id: "weather",
      type: "Weather Observation",
      label: ontologyCurrentForecast?.shortForecast ?? "Forecast pending",
      metric: ontologyForecastTemperature == null ? "—" : `${Math.round(ontologyForecastTemperature)}°F`,
      status: ontologyWeatherStatus,
      freshness: weatherUpdated ? `Checked ${formatDateTime(weatherUpdated)}` : "Connecting to destination forecast",
      source: "National Weather Service",
      fields: [
        { label: "Temperature", value: ontologyForecastTemperature == null ? "Unavailable" : `${Math.round(ontologyForecastTemperature)}°F` },
        { label: "Relative humidity", value: ontologyCurrentForecast?.relativeHumidity?.value == null ? "Unavailable" : `${Math.round(ontologyCurrentForecast.relativeHumidity.value)}%` },
        { label: "Forecast", value: ontologyCurrentForecast?.shortForecast ?? "Pending" },
        { label: "Coordinates", value: destination ? `${destination.lat.toFixed(4)}, ${destination.lon.toFixed(4)}` : "Not resolved" },
      ],
    },
    {
      id: "alert",
      type: "Weather Alert",
      label: alerts[0]?.properties?.event ?? (alertsUpdated ? "No active heat alert" : "Alert feed pending"),
      metric: alerts.length ? `${alerts.length} active` : alertsUpdated ? "Clear" : "—",
      status: ontologyAlertStatus,
      freshness: alertsUpdated ? `Checked ${formatDateTime(alertsUpdated)}` : "Connecting to alert feed",
      source: "National Weather Service alerts",
      fields: [
        { label: "Severity", value: alerts[0]?.properties?.severity ?? (alertsUpdated ? "None" : "Pending") },
        { label: "Urgency", value: alerts[0]?.properties?.urgency ?? (alertsUpdated ? "None" : "Pending") },
        { label: "Expires", value: alerts[0]?.properties?.expires ? formatDateTime(alerts[0].properties!.expires) : "Not applicable" },
        { label: "Coverage", value: destination?.label ?? "No destination" },
      ],
    },
    {
      id: "area",
      type: "Response Area",
      label: ontologyLocationLabel,
      metric: selectedZone ? `HVI ${selectedZone.score}/5` : "Unmapped",
      status: ontologyHviStatus,
      freshness: `HVI source updated ${hviUpdated}`,
      source: "NYC Heat Vulnerability Index",
      fields: [
        { label: "Borough", value: selectedZone ? boroughLabels[selectedZone.borough] : destination?.borough ? boroughLabels[destination.borough] : "Unknown" },
        { label: "HVI rank", value: selectedZone ? `${selectedZone.score}/5 · ${riskLabels[selectedZone.score]}` : "Not mapped" },
        { label: "Associated ZIPs", value: selectedZone?.zips.join(", ") || selectedZip || "Unavailable" },
        { label: "Dispatch destination", value: destination?.label ?? "Not selected" },
      ],
    },
    {
      id: "demand",
      type: "Demand Forecast",
      label: "Modeled EMS pressure",
      metric: ontologyRiskWindow ? `${ontologyRiskWindow.score}/100` : "Pending",
      status: ontologyRiskStatus,
      freshness: weatherUpdated ? `Recomputed from current context at ${formatDateTime(weatherUpdated)}` : "Waiting for forecast and call history",
      source: "CodeRed derived model",
      fields: [
        { label: "Next 48 hours", value: riskWindows.length ? `${ontologyProjectedTotal} calls · ${ontologyLowerTotal}–${ontologyUpperTotal} range` : "Pending" },
        { label: "Peak window", value: ontologyPeakWindow ? `${ontologyPeakWindow.label} · ${ontologyPeakWindow.score}/100` : "Pending" },
        { label: "Recent baseline", value: `${riskBaselines.recentDaily.toFixed(1)} calls/day` },
        { label: "Historical baseline", value: `${riskBaselines.historicalDaily.toFixed(1)} calls/day` },
      ],
    },
    {
      id: "base",
      type: "Operating Base",
      label: base?.label ?? "Operating base not selected",
      metric: ontologyBaseDistance == null ? "—" : `${ontologyBaseDistance.toFixed(1)} mi`,
      status: base ? "normal" : "unknown",
      freshness: base ? "Current operator selection" : "Awaiting operator input",
      source: base?.source === "facility" ? "NYC Facilities Database" : "NYC Planning GeoSearch",
      fields: [
        { label: "Location", value: base?.label ?? "Not selected" },
        { label: "Borough", value: base?.borough ? boroughLabels[base.borough] : "Unknown" },
        { label: "ZIP", value: base?.zip ?? "Unavailable" },
        { label: "Straight-line to area", value: ontologyBaseDistance == null ? "Unavailable" : `${ontologyBaseDistance.toFixed(1)} miles` },
      ],
    },
    {
      id: "history",
      type: "EMS Call History",
      label: `${callScope === "heat" ? "Heat-related" : "All"} incidents`,
      metric: ontologySelectedCalls.toLocaleString(),
      status: ontologyHistoryStatus,
      freshness: `${fromDate} through ${toDate}`,
      source: "FDNY EMS Incident Dispatch Data",
      fields: [
        { label: "Neighborhood-associated calls", value: ontologySelectedCalls.toLocaleString() },
        { label: "Recent daily baseline", value: `${riskBaselines.recentDaily.toFixed(1)}` },
        { label: "Historical daily baseline", value: `${riskBaselines.historicalDaily.toFixed(1)}` },
        { label: "Recent vs historical", value: riskBaselines.historicalDaily ? `${Math.round((ontologyHistoryRatio - 1) * 100)}%` : "Pending" },
      ],
    },
    {
      id: "hospital",
      type: "Receiving Facility",
      label: ontologyHospital?.facname ?? "No mapped hospital within 5 mi",
      metric: ontologyHospital ? `${ontologyHospital.distance.toFixed(1)} mi` : "—",
      status: ontologyHospital ? "normal" : "unknown",
      freshness: "Mapped facility context; availability not connected",
      source: "NYC Facilities Database",
      fields: [
        { label: "Facility", value: ontologyHospital?.facname ?? "Not found" },
        { label: "Address", value: ontologyHospital?.address ?? "Unavailable" },
        { label: "Straight-line distance", value: ontologyHospital ? `${ontologyHospital.distance.toFixed(1)} miles` : "Unavailable" },
        { label: "Operational status", value: "Confirm in agency systems" },
      ],
    },
  ];

  const ontologyRelations: OntologyRelation[] = [
    { id: "weather-area", from: "weather", to: "area", verb: "conditions", status: ontologyWeatherStatus },
    { id: "alert-area", from: "alert", to: "area", verb: "affects", status: ontologyAlertStatus },
    { id: "area-demand", from: "area", to: "demand", verb: "drives", status: ontologyRiskStatus },
    { id: "base-area", from: "base", to: "area", verb: "covers", status: base ? "normal" : "unknown" },
    { id: "history-demand", from: "history", to: "demand", verb: "informs", status: ontologyHistoryStatus },
    { id: "area-hospital", from: "area", to: "hospital", verb: "routes to", status: ontologyHospital ? "normal" : "unknown" },
  ];

  const ontologyRecommendations: OntologyRecommendation[] = [
    {
      id: "staging-review",
      priority: ontologyRiskStatus === "critical" || ontologyRiskStatus === "elevated" ? "Prepare" : "Review",
      title: `${ontologyLocationLabel}: review heat-response posture`,
      rationale: ontologyRiskWindow
        ? `Current modeled pressure is ${ontologyRiskWindow.score}/100 with HVI ${selectedZone?.score ?? "unavailable"}/5. Review staffing and staging through established supervisory procedures.`
        : "The risk model is still resolving weather and local call-history evidence. Maintain routine monitoring.",
      evidence: ["Demand forecast", "HVI response area", "Recent EMS baseline"],
    },
    {
      id: "forecast-review",
      priority: alerts.length || ontologyWeatherStatus === "elevated" || ontologyWeatherStatus === "critical" ? "Prepare" : "Observe",
      title: ontologyPeakWindow ? `Monitor the ${ontologyPeakWindow.label} peak window` : "Monitor the next NWS update",
      rationale: ontologyPeakWindow
        ? `The highest modeled six-hour window reaches a ${ontologyPeakWindow.heatIndex}°F heat index and ${ontologyPeakWindow.score}/100 pressure score.`
        : "A destination-specific forecast is not yet available.",
      evidence: ["NWS hourly forecast", "NWS active alerts"],
    },
    {
      id: "facility-review",
      priority: ontologyHospital ? "Review" : "Prepare",
      title: ontologyHospital ? `Confirm ${ontologyHospital.facname}` : "Confirm receiving-facility options",
      rationale: ontologyHospital
        ? `This is the nearest mapped hospital at ${ontologyHospital.distance.toFixed(1)} miles straight-line. Capability, traffic, diversion, and capacity are not connected.`
        : "No mapped hospital was returned within five miles of the selected destination.",
      evidence: ["NYC Facilities Database", "Destination coordinates"],
    },
    {
      id: "trend-review",
      priority: ontologyHistoryStatus === "elevated" ? "Prepare" : ontologyHistoryStatus === "watch" ? "Review" : "Observe",
      title: "Compare recent call pressure with the historical baseline",
      rationale: riskBaselines.historicalDaily
        ? `The bounded recent baseline is ${riskBaselines.recentDaily.toFixed(1)} calls/day versus ${riskBaselines.historicalDaily.toFixed(1)} historically for the selected geography.`
        : "Historical regional call evidence is still loading.",
      evidence: ["FDNY EMS incident aggregates", `${fromDate} to ${toDate}`],
    },
  ];

  if (!baseSessionActive) {
    const selectedBase = emsBases.find((facility) => facility.uid === baseSessionSelection);
    return (
      <main className="base-login-shell">
        <section className="base-login-visual" aria-label="CodeRed operational overview">
          <div className="base-login-crosses" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
          <header className="base-login-brand">
            <span className="minimal-cross" aria-hidden="true" />
            <div><strong>CODERED</strong><small>NYC EXTREME WEATHER OPERATIONS</small></div>
          </header>
          <div className="base-login-copy">
            <span>BASE-SCOPED DECISION INTELLIGENCE</span>
            <h1>One operating picture.<br />Every heat-risk object connected.</h1>
            <p>Select the EMS base responsible for this session. CodeRed will resolve the nearest response area, forecast, demand model, facilities, map, and ontology around that base.</p>
          </div>
          <div className="base-login-model" aria-label="Base session data model">
            <article><i>01</i><div><strong>Resolve</strong><span>Base → response area</span></div></article>
            <article><i>02</i><div><strong>Connect</strong><span>Weather → HVI → calls</span></div></article>
            <article><i>03</i><div><strong>Assess</strong><span>Demand → facility context</span></div></article>
            <article><i>04</i><div><strong>Act</strong><span>Human-confirmed decisions</span></div></article>
          </div>
          <footer><span>Public-data planning environment</span><span>Human-in-the-loop · No autonomous dispatch</span></footer>
        </section>

        <section className="base-login-panel" aria-label="Operating base login">
          <div className="login-system-status"><i /><span>SYSTEM ONLINE</span><small>{hviRows.length && facilities.length ? "Ontology sources synchronized" : "Connecting public data sources"}</small></div>
          <form onSubmit={activateBaseSession}>
            <div className="login-mark-wrap"><span className="minimal-cross large" aria-hidden="true" /></div>
            <span className="login-eyebrow">CODERED OPERATIONAL ACCESS</span>
            <h2>Start a base session</h2>
            <p>The selected operating base becomes the fixed anchor for every map, model, forecast, and agent response in this session.</p>
            <label htmlFor="base-session-select">OPERATING BASE</label>
            <div className="base-select-field">
              <i aria-hidden="true" />
              <select id="base-session-select" value={baseSessionSelection} onChange={(event) => setBaseSessionSelection(event.target.value)} disabled={loading || !emsBases.length}>
                {!emsBases.length && <option value="">Loading NYC EMS bases…</option>}
                {emsBases.map((facility) => <option key={facility.uid} value={facility.uid}>{facility.facname} · {boroughLabels[facility.boro]}</option>)}
              </select>
            </div>
            <div className="base-login-preview">
              <span>SESSION SCOPE</span>
              <strong>{selectedBase?.facname ?? "Resolving base directory"}</strong>
              <small>{selectedBase ? `${selectedBase.address ?? "Mapped facility"} · ${boroughLabels[selectedBase.boro]} ${selectedBase.zipcode ?? ""}` : "NYC Facilities Database"}</small>
            </div>
            <button className="base-login-submit" type="submit" disabled={loading || !selectedBase}>
              {loading ? "Synchronizing data" : "Enter command center"}<span>→</span>
            </button>
            <div className="login-assurance"><i /><p><strong>BASE-LOCKED CONTEXT</strong><span>Change operating base only by ending this session.</span></p></div>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="ops-shell">
      <aside className="ops-sidebar">
        <button className="ops-brand code-red-brand" type="button" aria-label="CodeRed EMS Command" onClick={() => openSection("operations")}>
          <span className="minimal-cross" aria-hidden="true" />
          <span className="brand-wordmark" aria-hidden="true"><b>CODE</b><strong>RED</strong><small>BASE COMMAND</small></span>
        </button>
        <nav aria-label="Dashboard navigation">
          <button type="button" aria-label="Base Command" className={activeSection === "operations" ? "active" : ""} aria-current={activeSection === "operations" ? "page" : undefined} onClick={() => openSection("operations")}><i className="nav-symbol command" aria-hidden="true" /><span>Base Command</span></button>
          <button type="button" aria-label="Live Map" className={activeSection === "map" ? "active" : ""} aria-current={activeSection === "map" ? "page" : undefined} onClick={() => openSection("map")}><i className="nav-symbol map" aria-hidden="true" /><span>Live Map</span></button>
          <button type="button" aria-label="Ontology" className={activeSection === "ontology" ? "active" : ""} aria-current={activeSection === "ontology" ? "page" : undefined} onClick={() => openSection("ontology")}><i className="nav-symbol ontology" aria-hidden="true" /><span>Ontology</span></button>
          <button type="button" aria-label="Forecast and Risk" className={activeSection === "risk" ? "active" : ""} aria-current={activeSection === "risk" ? "page" : undefined} onClick={() => openSection("risk")}><i className="nav-symbol risk" aria-hidden="true" /><span>Forecast & Risk</span></button>
          <button type="button" aria-label="Agent" className={activeSection === "agent" ? "active" : ""} aria-current={activeSection === "agent" ? "page" : undefined} onClick={() => openSection("agent")}><i className="nav-symbol agent" aria-hidden="true" /><span>Agent</span></button>
          <button type="button" aria-label="Sources" className={activeSection === "sources" ? "active" : ""} aria-current={activeSection === "sources" ? "page" : undefined} onClick={() => openSection("sources")}><i className="nav-symbol sources" aria-hidden="true" /><span>Sources</span></button>
        </nav>
        <div className="sidebar-base-scope"><span>ACTIVE BASE</span><strong>{base?.label ?? "No base"}</strong><small>{base?.borough ? boroughLabels[base.borough] : "NYC"} · Fixed session anchor</small></div>
        <div className="sidebar-data-status"><i /><div><strong>Ontology synchronized</strong><span>Planning prototype</span></div></div>
      </aside>

      <div className="ops-workspace">
        <header className="ops-header">
          <div><p>CODERED / {activeSection.toUpperCase()}</p><h1>{sectionTitles[activeSection]}</h1></div>
          <div className="header-base"><span>OPERATING BASE</span><strong>{base?.label ?? "Not selected"}</strong></div>
          <div className="header-status"><span><i /> LIVE</span><strong>{new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }).format(new Date())}</strong><button type="button" onClick={endBaseSession}>Switch base</button></div>
        </header>

        {activeSection === "operations" && <div className="dashboard-view" id="operations">
          <section className="freshness-strip" id="freshness" aria-label="Data freshness">
            <article className="live"><span>BASE OBJECT</span><strong>{base?.label ?? "Not selected"}</strong><small>Fixed ontology anchor for this session</small></article>
            <article><span>HVI MODEL</span><strong>{hviUpdated}</strong><small>Official neighborhood vulnerability baseline</small></article>
            <article className="live"><span>NWS SIGNALS</span><strong>{weatherUpdated ? "Connected" : "Loading"}</strong><small>Destination-specific forecast and alerts</small></article>
            <article><span>EMS INCIDENTS</span><strong>Through Jun 30, 2026</strong><small>Recent and historical demand evidence</small></article>
          </section>

          <section className={`live-alert-banner ${alerts.length ? "active" : alertsUpdated ? "clear" : "checking"}`} role="status" aria-live="polite">
            <div className="alert-signal"><i /><span>LIVE NWS HEAT ALERT</span></div>
            <div className="alert-copy">
              <strong>{alerts[0]?.properties?.event ?? (alertsUpdated ? "No active heat alert" : "Checking destination…")}</strong>
              <p>{alerts[0]?.properties?.headline ?? (alertsUpdated ? `No heat-specific NWS alert applies to ${destination?.label ?? "the selected destination"}.` : "Connecting to the National Weather Service active-alert feed.")}</p>
            </div>
            <small>{alerts[0]?.properties?.expires ? `Expires ${formatDateTime(alerts[0].properties?.expires)}` : alertsUpdated ? `Checked ${formatDateTime(alertsUpdated)}` : "Refreshes every 10 min"}</small>
          </section>

          <section className="location-section">
          <div className="section-heading"><span>01</span><div><p>BASE-SCOPED OPERATIONS</p><h2>Fixed operating base and active response location</h2></div><small>Every object, forecast, and recommendation remains anchored to this base</small></div>
          <div className="location-grid">
            <div className="locked-base-card">
              <span>SESSION OPERATING BASE</span>
              <div><i className="minimal-cross" aria-hidden="true" /><strong>{base?.label ?? "Operating base"}</strong></div>
              <p>{base?.zip ? `${base.zip} · ` : ""}{base?.borough ? boroughLabels[base.borough] : "NYC"}</p>
              <small><i /> BASE LOCKED FOR THIS SESSION</small>
            </div>
            <form onSubmit={(event) => handleSearch(event, "destination")}>
              <label htmlFor="destination-search">DISPATCH ADDRESS OR RESPONSE AREA</label>
              <div className="search-field"><i className="destination-icon" /><input id="destination-search" list="zone-suggestions" value={destinationQuery} onChange={(event) => setDestinationQuery(event.target.value)} placeholder="Exact address, place, ZIP, or neighborhood" /><button type="submit" disabled={searching === "destination"}>{searching === "destination" ? "Updating" : "Update all views"}</button></div>
              <span className="location-meta">{destination?.zip ? `${destination.zip} · ` : ""}{destination?.borough ? boroughLabels[destination.borough] : "NYC"}<b className={destinationAuto ? "auto" : "manual"}>{destinationAuto ? "AUTO NEAREST" : "MANUAL"}</b></span>
              <div className="destination-quick-select">
                <select aria-label="Select dispatch neighborhood" value={selectedAreaCode} onChange={(event) => selectZone(event.target.value)}>
                  <option value="">Select HVI neighborhood</option>
                  {zones.map((zone) => <option key={zone.code} value={zone.code}>{zone.name} · HVI {zone.score}/5</option>)}
                </select>
                <button type="button" onClick={autoSelectNearestDestination}>Nearest to base</button>
              </div>
            </form>
            <datalist id="zone-suggestions">{zones.map((zone) => <option key={zone.code} value={zone.name}>{`HVI ${zone.score}/5 · ${zone.zips.join(", ")}`}</option>)}</datalist>
          </div>
          {message && <p className="inline-message">{message}</p>}
        </section>

        <section className="ops-kpis" aria-label="Current response summary">
          <article><div><span>DESTINATION HVI</span><strong className={(selectedZone?.score ?? 0) >= 4 ? "alert" : ""}>{selectedZone?.score ?? "—"}<small>/5</small></strong><p>{selectedZone ? `${selectedZone.name} · ${riskLabels[selectedZone.score]}` : "No mapped zone"}</p></div><Sparkline values={localHviSeries} bars color="#dc3f48" fill="#f1b9bd" /></article>
          <article><div><span>CURRENT FORECAST</span><strong>{forecast[0]?.temperature ?? "—"}<small>{forecast[0] ? `°${forecast[0].temperatureUnit}` : ""}</small></strong><p>{forecast[0] ? `${forecast[0].shortForecast} · ${destination?.label ?? "destination"}` : `Loading ${destination?.label ?? "regional"} forecast`}</p></div><Sparkline values={forecastSeries.map((point) => point.temperature)} color="#168de2" fill="#d9ecfb" /></article>
          <article><div><span>RELATIVE HUMIDITY</span><strong>{forecast[0]?.relativeHumidity?.value == null ? "—" : Math.round(forecast[0].relativeHumidity.value)}<small>{forecast[0]?.relativeHumidity?.value == null ? "" : "%"}</small></strong><p>{destination?.label ?? "Destination-specific NWS feed"}</p></div><Sparkline values={forecastSeries.map((point) => point.humidity ?? 0)} color="#06a9b8" fill="#d2f1f3" /></article>
          <article><div><span>NEIGHBORHOOD EMS CALLS</span><strong>{selectedZone ? Math.round(callCounts.get(selectedZone.code) ?? 0).toLocaleString() : "—"}</strong><p>{selectedZone?.name ?? "No neighborhood"} · {fromDate.slice(5)} to {toDate.slice(5)}</p></div><Sparkline values={callTrend.map((point) => point.calls)} bars color="#168de2" fill="#b9dcf6" /></article>
        </section>

        <ResponseAnalytics forecastSeries={forecastSeries} callTrend={callTrend} priorities={localPriorityRows} regionName={selectedZone?.name ?? destination?.label ?? "Selected area"} selectedAreaCode={selectedZone?.code} onSelectZone={selectZone} />
        <div className="view-actions"><button type="button" onClick={() => openSection("map")}>Inspect map <span>→</span></button><button type="button" className="primary" onClick={() => openSection("ontology")}>Open operational model <span>→</span></button></div>
        </div>}

        {activeSection === "map" && <div className="dashboard-view map-dashboard-view" id="map">
        <section className="street-map-section" id="response-map">
          <div className="section-heading compact">
            <span>MAP</span>
            <div><p>MULTI-SIGNAL DISPATCH INTELLIGENCE</p><h2>{selectedZone?.name ?? destination?.label ?? "NYC response view"}</h2></div>
          </div>
          <form className="map-call-filters" onSubmit={analyzeHistory}>
            <div><span>EMS CALL HISTORY</span><strong>Update the call layer</strong><small>Available through June 30, 2026</small></div>
            <label>FROM<input type="date" min="2013-01-01" max="2026-06-30" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setRegionalCallDays([]); setRegionalAllCallDays([]); }} /></label>
            <label>TO<input type="date" min="2013-01-01" max="2026-06-30" value={toDate} onChange={(event) => { setToDate(event.target.value); setRegionalCallDays([]); setRegionalAllCallDays([]); }} /></label>
            <label>CALL TYPE<select value={callScope} onChange={(event) => { setCallScope(event.target.value as CallScope); setRegionalCallDays([]); setRegionalAllCallDays([]); }}><option value="heat">Heat calls</option><option value="all">All EMS calls</option></select></label>
            <button type="submit" disabled={historyLoading}>{historyLoading ? "Updating" : "Update map"}</button>
          </form>
          {historyError && <p className="history-error map-history-error">{historyError}</p>}
          <div className="surge-timeline">
            <div><span>DESTINATION-SPECIFIC 6-HOUR FORECAST</span><strong>{selectedForecast ? `${formatHour(selectedForecast.startTime)} · ${selectedForecast.temperature}°${selectedForecast.temperatureUnit} · ${selectedForecast.relativeHumidity?.value == null ? "RH unavailable" : `${Math.round(selectedForecast.relativeHumidity.value)}% RH`}` : "Waiting for NWS forecast"}</strong><small>Updates for the exact dispatch coordinates</small></div>
            <div className="timeline-hours">{forecast.slice(0, 6).map((period, index) => <button type="button" key={period.number} className={index === forecastHourIndex ? "active" : ""} onClick={() => { setForecastHourIndex(index); setLayerMode("surge"); }}><span>{formatHour(period.startTime)}</span><strong>{period.temperature}°</strong></button>)}</div>
            <small>Score = HVI 45% + selected historical EMS calls 35% + NWS temperature/humidity 20%. Planning index only.</small>
          </div>
          <div className="map-toolbar">
            <div><span>MAP INDEX</span><small>Select one risk surface and toggle response assets</small></div>
            <div className="map-layer-controls" role="group" aria-label="Map index and response assets">
              <button type="button" className={layerMode === "hvi" ? "active" : ""} onClick={() => setLayerMode(layerMode === "hvi" ? "none" : "hvi")}><i className="heat-swatch" /> HVI</button>
              <button type="button" className={layerMode === "surface" ? "active" : ""} onClick={() => setLayerMode(layerMode === "surface" ? "none" : "surface")}><i className="surface-swatch" /> Surface heat</button>
              <button type="button" className={layerMode === "surge" ? "active" : ""} onClick={() => setLayerMode(layerMode === "surge" ? "none" : "surge")}><i className="surge-swatch" /> Forecast risk</button>
              <button type="button" className={layerMode === "calls" ? "active" : ""} onClick={() => setLayerMode(layerMode === "calls" ? "none" : "calls")}><i className="calls-swatch" /> EMS calls</button>
              <button type="button" className={showHospitals ? "active" : ""} onClick={() => setShowHospitals((value) => !value)}><i className="hospital-swatch">H</i> Hospitals</button>
              <button type="button" className={showEms ? "active" : ""} onClick={() => setShowEms((value) => !value)}><i className="ems-swatch">E</i> EMS bases</button>
            </div>
          </div>
          <div className="street-map-layout">
            <div className="map-frame">
              {loading && <div className="map-loading">Loading NYC street map…</div>}
              <ResponseMap zones={zones} facilities={facilities} base={base} destination={destination} selectedAreaCode={selectedZone?.code} layerMode={layerMode} callCounts={callCounts} callScope={callScope} surgeScores={surgeScores} surgePeriod={selectedForecast} showHospitals={showHospitals} showEms={showEms} onSelectZone={selectZone} />
              {layerMode === "hvi" && <div className="hvi-legend"><span>HVI</span>{[1,2,3,4,5].map((score) => <i key={score} style={{ backgroundColor: heatColors[score] }}>{score}</i>)}<em>higher risk</em></div>}
              {layerMode === "surface" && <div className="surface-legend"><span>SURFACE TEMP DEVIATION</span><i />{[-8,-4,0,4,8].map((value) => <b key={value}>{value > 0 ? "+" : ""}{value}°</b>)}<em>vs NYC summer mean</em></div>}
              {layerMode === "calls" && <div className="call-legend"><span>EMS {callScope === "heat" ? "HEAT" : "TOTAL"} CALLS</span><i /><em>darker = more calls</em></div>}
              {layerMode === "surge" && <div className="surge-legend"><span>HEAT SURGE</span><i /><em>0–100 relative planning score</em></div>}
            </div>
            <aside className="live-brief">
              <div className="brief-status"><span>DESTINATION BRIEF</span><i /></div>
              <div className="brief-destination"><small>HVI NEIGHBORHOOD</small><strong>{selectedZone?.score ?? "—"}<span>/5</span></strong><p>{selectedZone?.name ?? destination?.label ?? "Select a location"}</p><small className="brief-zips">ZIPs {selectedZone?.zips.join(", ") || selectedZip || "not mapped"}</small></div>
              <div className="current-weather"><div><span>CURRENT NWS FORECAST</span><small>{forecast[0] ? formatHour(forecast[0].startTime) : "Pending"}</small></div><strong>{forecast[0]?.temperature ?? "—"}<em>{forecast[0] ? `°${forecast[0].temperatureUnit}` : ""}</em></strong><p>{forecast[0]?.shortForecast ?? "Forecast unavailable"} · {forecast[0]?.relativeHumidity?.value == null ? "Humidity unavailable" : `${Math.round(forecast[0].relativeHumidity.value)}% RH`}</p></div>
              <div className="brief-surge"><div><span>SELECTED-HOUR RISK</span><strong>{selectedZone ? surgeScores.get(selectedZone.code) ?? "—" : "—"}<small>/100</small></strong></div><p>{selectedForecast ? `${formatHour(selectedForecast.startTime)} · relative neighborhood signal` : "Waiting for hourly weather"}</p></div>
              <div className="surface-context"><span>MICROCLIMATE BASELINE</span><strong>30 m Landsat source</strong><p>Historical surface temperature is a separate exposure signal—not the current air temperature. Select <b>Surface heat</b> to inspect block-scale variation.</p></div>
              <div className="hourly-panel">
                <div className="hourly-heading"><span>NWS HOURLY FORECAST</span><small>{weatherUpdated ? `Updated ${formatHour(weatherUpdated)}` : "Connecting…"}</small></div>
                <div className="hourly-list">{forecast.length ? forecast.slice(0,4).map((period, index) => <button type="button" className={index === forecastHourIndex ? "active" : ""} key={period.number} onClick={() => { setForecastHourIndex(index); setLayerMode("surge"); }}><span>{formatHour(period.startTime)}</span><strong>{period.temperature}°{period.temperatureUnit}</strong><small>{period.relativeHumidity?.value == null ? "—" : `${Math.round(period.relativeHumidity.value)}% RH`}</small><p>{period.shortForecast}</p></button>) : <p className="forecast-empty">Hourly weather is temporarily unavailable.</p>}</div>
              </div>
              <div className="nearest-list"><span>NEAREST SUPPORT</span>{nearbyFacilities.slice(0,4).map((facility) => <article key={`${facility.kind}-${facility.uid}`}><i className={facility.kind}>{facility.kind === "hospital" ? "H" : "+"}</i><div><strong>{facility.facname}</strong><small>{facility.distance.toFixed(1)} mi · {facility.kind === "hospital" ? "Hospital" : "EMS base"}</small></div></article>)}</div>
              <p className="brief-caveat">Decision-support prototype. EMS incidents are ZIP aggregates associated with each HVI neighborhood; ZIP and NTA boundaries do not align exactly. NWS forecast and alerts are current. This map is not a navigation or dispatch system.</p>
            </aside>
          </div>
          <div className="map-signal-explainer" aria-label="How the map signals relate">
            <header><span>SIGNAL STACK</span><strong>How CodeRed turns public data into operational context</strong><small>Each signal remains independently inspectable; the combined score is advisory.</small></header>
            <div className="map-intelligence-grid">
              <article className={layerMode === "surface" ? "active" : ""}><span>PHYSICAL EXPOSURE</span><strong>Landsat surface heat</strong><p>Fine-grain historical deviation from the NYC summer mean, smoothed across roughly half a mile.</p></article>
              <article className={layerMode === "hvi" ? "active" : ""}><span>STRUCTURAL RISK</span><strong>Heat vulnerability</strong><p>Neighborhood HVI reflects heat exposure, green space, home cooling access, income, and health sensitivity.</p></article>
              <article><span>CURRENT CONDITIONS</span><strong>Live NWS forecast</strong><p>Address-specific temperature, humidity, precipitation, alerts, and the next 48 hours.</p></article>
              <article className={layerMode === "surge" || layerMode === "calls" ? "active" : ""}><span>OPERATIONAL IMPACT</span><strong>EMS demand pressure</strong><p>Recent and historical calls combined with forecast weather and vulnerability.</p></article>
            </div>
          </div>
        </section>
        </div>}

        {activeSection === "ontology" && <div className="dashboard-view" id="ontology">
          <OntologyWorkspace
            objects={ontologyObjects}
            relations={ontologyRelations}
            recommendations={ontologyRecommendations}
            locationLabel={ontologyLocationLabel}
            onOpenMap={() => { setLayerMode("surge"); openSection("map"); }}
            onAskAgent={(question) => { setAgentQuestion(question); openSection("agent"); }}
          />
        </div>}

        {activeSection === "risk" && <div className="dashboard-view" id="risk">
          <RiskAssessment
            regionName={selectedZone?.name ?? destination?.label ?? "Selected response area"}
            hvi={selectedZone?.score ?? 0}
            riskWindows={riskWindows}
            dailyBaseline={riskBaselineDaily}
            recentDaily={riskBaselines.recentDaily}
            historicalDaily={riskBaselines.historicalDaily}
            historyPeriod={`${fromDate} to ${toDate}`}
            weatherUpdated={weatherUpdated}
            hasAlert={alerts.length > 0}
            onOpenMap={() => { setLayerMode("surge"); openSection("map"); }}
          />
        </div>}

        {activeSection === "agent" && <div className="dashboard-view" id="agent">
        <section className="agent-section">
          <div className="section-heading compact"><span>05</span><div><p>ONTOLOGY-GROUNDED OPERATIONS CHAT</p><h2>CodeRed Agent</h2></div><small>Reasoning traces from the active base, linked objects, and public-data context</small></div>
          <div className="agent-layout">
            <div className="agent-chat-panel">
              <header className="agent-chat-header"><i>+</i><div><strong>CodeRed Agent</strong><p>{base?.label ?? "No base"} → {selectedZone?.name ?? destination?.label ?? "No destination selected"}</p></div><span className={agentThinking ? "thinking" : ""}><i /> {agentThinking ? "ANALYZING" : "ONTOLOGY CONNECTED"}</span></header>
              <div className="agent-messages" ref={agentMessagesRef} role="log" aria-live="polite" aria-busy={agentThinking} aria-label="Conversation with CodeRed Agent">
                {agentMessages.map((chatMessage) => chatMessage.role === "user" ? (
                  <article className="agent-message user" key={chatMessage.id}><span>YOU</span><p>{chatMessage.body}</p></article>
                ) : (
                  <article className="agent-message assistant" key={chatMessage.id}>
                    <i>CR</i>
                    <div><span>CODERED AGENT</span><h3>{chatMessage.heading}</h3><p>{chatMessage.body}</p><div className="agent-citations">{chatMessage.evidence.map((item) => <small key={`${chatMessage.id}-${item}`}>{item}</small>)}</div></div>
                  </article>
                ))}
                {agentThinking && <article className="agent-message assistant agent-typing" aria-label="CodeRed Agent is analyzing"><i>CR</i><div><span>CODERED AGENT</span><p><b /><b /><b /></p></div></article>}
              </div>
              <div className="agent-suggested-prompts">
                {["Explain the operational ontology", "What is the 48-hour demand forecast?", "Where might be most affected?", "Which hospital is nearest?"].map((prompt) => <button type="button" key={prompt} disabled={agentThinking} onClick={() => askAgent(prompt)}>{prompt}</button>)}
              </div>
              <form className="agent-input" onSubmit={submitAgent}><input value={agentQuestion} disabled={agentThinking} onChange={(event) => setAgentQuestion(event.target.value)} placeholder="Ask a question in plain language…" aria-label="Message CodeRed Agent" /><button type="submit" disabled={!agentQuestion.trim() || agentThinking}>{agentThinking ? "Analyzing" : "Send"}</button></form>
              <p className="agent-disclaimer">Live data assistant for planning support. It does not issue dispatch instructions, assign units, or replace CAD and clinical protocols.</p>
            </div>
            <aside className="agent-context-panel">
              <div><span>LIVE CONTEXT</span><i /></div>
              <article><span>01</span><div><strong>Destination</strong><p>{destination?.label ?? "Not selected"}</p></div></article>
              <article><span>02</span><div><strong>Heat vulnerability</strong><p>{selectedZone ? `${selectedZone.score}/5 · ${riskLabels[selectedZone.score]}` : "Not mapped"}</p></div></article>
              <article><span>03</span><div><strong>48-hour model</strong><p>{riskWindows[0] ? `${riskWindows[0].score}/100 now · ${Math.round(riskWindows.reduce((sum, window) => sum + window.predictedCalls, 0)).toLocaleString()} projected calls` : "Loading evidence"}</p></div></article>
              <article><span>04</span><div><strong>Live alert</strong><p>{alerts[0]?.properties?.event ?? (alertsUpdated ? "No active heat alert" : "Checking NWS")}</p></div></article>
              <article><span>05</span><div><strong>Nearest support</strong><p>{nearbyFacilities[0] ? `${nearbyFacilities[0].facname} · ${nearbyFacilities[0].distance.toFixed(1)} mi` : "No facility within five miles"}</p></div></article>
              <p>Context refreshes whenever the operating base, dispatch address, HVI neighborhood, call-history range, or forecast changes.</p>
            </aside>
          </div>
        </section>
        </div>}

        {activeSection === "sources" && <div className="dashboard-view" id="sources">
        <section className="source-section">
          <div className="section-heading compact"><span>06</span><div><p>OFFICIAL SOURCES</p><h2>HVI, 48-hour weather, EMS history, and locations</h2></div></div>
          <div className="source-cards">
            <a href="https://a816-dohbesp.nyc.gov/IndicatorPublic/data-features/hvi/" target="_blank" rel="noreferrer"><span>HVI BASELINE</span><strong>NYC Heat Vulnerability Index</strong><small>Surface temperature, green space, home AC, and income · updated Apr 21, 2026</small></a>
            <a href="https://newyorkcitycouncil.github.io/heat_map/" target="_blank" rel="noreferrer"><span>SURFACE HEAT RASTER</span><strong>NYC Council Landsat Heat Map</strong><small>30 m Landsat 8 surface temperature · relative deviation from the NYC summer mean · smoothed for neighborhood context</small></a>
            <a href="https://www.weather.gov/documentation/services-web-api" target="_blank" rel="noreferrer"><span>LIVE + 48H WEATHER</span><strong>National Weather Service API</strong><small>Destination-specific hourly forecast and active alerts · auto-refreshing</small></a>
            <a href="https://data.cityofnewyork.us/Public-Safety/EMS-Incident-Dispatch-Data/76xm-jjuj" target="_blank" rel="noreferrer"><span>CALL HISTORY</span><strong>FDNY EMS Incident Dispatch Data</strong><small>ZIP-level public aggregates · mapped to associated neighborhoods</small></a>
            <a href="https://data.cityofnewyork.us/City-Government/Facilities-Database/ji82-xba5" target="_blank" rel="noreferrer"><span>FACILITIES</span><strong>NYC Facilities Database</strong><small>Mapped hospitals and EMS stations</small></a>
            <a href="https://geosearch.planninglabs.nyc/" target="_blank" rel="noreferrer"><span>GEOCODING</span><strong>NYC Planning GeoSearch</strong><small>NYC addresses and place search</small></a>
            <a href="https://a816-dohbesp.nyc.gov/IndicatorPublic/data-features/heat-report/" target="_blank" rel="noreferrer"><span>2026 REPORT</span><strong>NYC Heat-Related Mortality Report</strong><small>Current public-health context</small></a>
            <a href="#risk" onClick={(event) => { event.preventDefault(); openSection("risk"); }}><span>DERIVED MODEL</span><strong>CodeRed 48-hour demand estimate</strong><small>Recent and historical local calls · NWS heat index and humidity · HVI sensitivity · time profile</small></a>
          </div>
        </section>
        </div>}

        <footer><strong>CODERED · NYC HEAT OPERATIONS</strong><span>Street-level planning support for extreme heat readiness.</span><small>HVI BASELINE · {hviUpdated.toUpperCase()}</small></footer>
      </div>
    </main>
  );
}
