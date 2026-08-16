declare module "georaster" {
  export type ParsedGeoRaster = {
    noDataValue?: number | null;
    projection?: number | string;
    xmin: number;
    xmax: number;
    ymin: number;
    ymax: number;
    width: number;
    height: number;
    pixelWidth: number;
    pixelHeight: number;
    values?: number[][][];
  };

  export default function parseGeoRaster(
    source: ArrayBuffer,
  ): Promise<ParsedGeoRaster>;
}
