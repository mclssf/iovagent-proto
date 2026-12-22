import DOMPurify from 'dompurify';
import { loadAMap, type AMapCoordinate } from '@/utils/amap';

export type LatLngExpression = readonly [number, number] | { lat: number; lng: number };
export interface MapClickEvent {
  latlng: { lat: number; lng: number };
}

type Shape = AMap.Marker | AMap.Circle | AMap.CircleMarker | AMap.Polyline;
type Listener = (event: MapClickEvent) => void;
type ShapeEvent = 'click' | 'mouseover' | 'mouseout';

interface IconOptions {
  className?: string;
  html: string;
  iconSize?: [number, number];
  iconAnchor?: [number, number];
}

interface LayerOptions {
  color?: string;
  weight?: number;
  opacity?: number;
  fillColor?: string;
  fillOpacity?: number;
  radius?: number;
  dashArray?: string;
  interactive?: boolean;
  icon?: IconOptions;
  zIndexOffset?: number;
  lineCap?: string;
  lineJoin?: string;
  bubblingMouseEvents?: boolean;
}

interface PopupOptions {
  className?: string;
  offset?: [number, number];
  closeButton?: boolean;
  autoPan?: boolean;
  direction?: string;
  sticky?: boolean;
  opacity?: number;
}

interface ViewOptions {
  animate?: boolean;
  duration?: number;
  padding?: [number, number];
  maxZoom?: number;
}

function coordinate(point: LatLngExpression): AMapCoordinate {
  return 'lat' in point ? [point.lng, point.lat] : [point[1], point[0]];
}

function eventPoint(event: { lnglat?: AMap.LngLat }): MapClickEvent {
  return { latlng: { lat: event.lnglat?.getLat() ?? 0, lng: event.lnglat?.getLng() ?? 0 } };
}

export function latLng(lat: number, lng: number) {
  return { lat, lng };
}

export class Bounds {
  constructor(readonly points: LatLngExpression[]) {}
  isValid() { return this.points.length > 0; }
  pad(ratio: number) {
    const [west, south, east, north] = this.extent();
    const dx = (east - west) * ratio;
    const dy = (north - south) * ratio;
    return new Bounds([[south - dy, west - dx], [north + dy, east + dx]]);
  }
  extent() {
    const xs = this.points.map(point => coordinate(point)[0]);
    const ys = this.points.map(point => coordinate(point)[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
  }
}

export function latLngBounds(points: LatLngExpression[]) { return new Bounds(points); }

export class Map {
  private readonly layers = new Set<Layer>();
  private info: AMap.InfoWindow | null = null;
  private tooltip: AMap.InfoWindow | null = null;
  private tooltipOwner?: Layer;
  private readonly satellite: InstanceType<typeof AMap.TileLayer.Satellite>;
  private readonly roads: InstanceType<typeof AMap.TileLayer.RoadNet>;

  constructor(readonly api: typeof AMap, readonly native: AMap.Map, readonly container: HTMLDivElement) {
    this.satellite = new api.TileLayer.Satellite();
    this.roads = new api.TileLayer.RoadNet();
  }

  addLayer(layer: Layer) { this.layers.add(layer); }
  removeLayer(layer: Layer) { this.native.remove(layer.shape!); this.layers.delete(layer); }
  hasLayer(layer: Layer) { return this.layers.has(layer); }
  getContainer() { return this.container; }
  getZoom() { return this.native.getZoom(); }
  setView(point: LatLngExpression, zoom: number, options?: ViewOptions) {
    this.native.setZoomAndCenter(zoom, coordinate(point), options?.animate === false);
  }
  flyTo(point: LatLngExpression, zoom: number, options?: ViewOptions) {
    this.native.setZoomAndCenter(zoom, coordinate(point), false, Math.round((options?.duration ?? .5) * 1000));
  }
  fitBounds(bounds: Bounds, options?: ViewOptions) {
    if (!bounds.isValid()) return;
    const [west, south, east, north] = bounds.extent();
    if (west === east && south === north) {
      this.setView([south, west], options?.maxZoom ?? 12, options);
      return;
    }
    const [horizontal, vertical] = options?.padding ?? [30, 30];
    this.native.setBounds(new this.api.Bounds([west, south], [east, north]), options?.animate === false,
      [vertical, horizontal, vertical, horizontal]);
  }
  on(name: 'click', listener: Listener) { this.native.on(name, (event) => listener(eventPoint(event))); }
  once(name: 'moveend', listener: () => void) {
    const handler = () => { this.native.off(name, handler); listener(); };
    this.native.on(name, handler);
  }
  invalidateSize() {
    const map = this.native as AMap.Map & { resize?: () => void };
    map.resize?.();
  }
  remove() { this.closePopup(); this.closeTooltip(); this.native.destroy(); this.layers.clear(); }
  setBaseStyle(style: 'standard' | 'satellite') {
    if (style === 'satellite') this.native.add([this.satellite, this.roads]);
    else this.native.remove([this.satellite, this.roads]);
  }
  closePopup() { this.info?.close(); this.info = null; }
  closeTooltip(owner?: Layer) {
    if (owner && owner !== this.tooltipOwner) return;
    this.tooltip?.close();
    this.tooltip = null;
    this.tooltipOwner = undefined;
  }
  popup(owner: Layer, point: LatLngExpression, html: string, options: PopupOptions, tooltip = false) {
    if (tooltip) {
      if (this.info?.getIsOpen()) return;
      this.closeTooltip();
    } else {
      this.closeTooltip();
      this.closePopup();
    }
    const content = document.createElement('div');
    content.className = options.className ?? '';
    content.innerHTML = DOMPurify.sanitize(html);
    const [x, y] = options.offset ?? [0, -10];
    const info = new this.api.InfoWindow({
      content,
      offset: new this.api.Pixel(x, y),
      autoMove: options.autoPan ?? false,
      isCustom: tooltip,
    });
    info.open(this.native, coordinate(point));
    if (tooltip) { this.tooltip = info; this.tooltipOwner = owner; }
    else this.info = info;
  }
}

export async function createAssetMap(element: HTMLDivElement, center: LatLngExpression, zoom: number, scrollWheel = true) {
  const api = await loadAMap(['AMap.ToolBar']);
  const native = new api.Map(element, {
    center: coordinate(center), zoom, scrollWheel, viewMode: '2D', mapStyle: 'amap://styles/whitesmoke',
  });
  native.addControl(new api.ToolBar({ position: 'RB' }));
  return new Map(api, native, element);
}

function styleOptions(options: LayerOptions) {
  return {
    strokeColor: options.color,
    strokeWeight: options.weight,
    strokeOpacity: options.opacity,
    strokeStyle: options.dashArray ? 'dashed' as const : 'solid' as const,
    fillColor: options.fillColor,
    fillOpacity: options.fillOpacity,
  };
}

class Layer {
  shape?: Shape;
  protected map?: Map;
  protected markerContent?: HTMLElement;
  private popupContent?: { html: string; options: PopupOptions };
  private listeners: [ShapeEvent, Listener][] = [];

  constructor(readonly kind: 'marker' | 'circleMarker' | 'circle' | 'polyline',
    protected points: LatLngExpression[], protected options: LayerOptions = {}) {}

  addTo(map: Map) {
    this.map = map;
    const { api } = map;
    if (!this.shape) {
      const point = coordinate(this.points[0]!);
      const style = { ...styleOptions(this.options), bubble: this.options.bubblingMouseEvents ?? false,
        clickable: this.options.interactive !== false, cursor: this.options.interactive === false ? 'default' : 'pointer' };
      if (this.kind === 'polyline') this.shape = new api.Polyline({ ...style, path: this.points.map(coordinate) });
      else if (this.kind === 'circle') this.shape = new api.Circle({ ...style, center: point, radius: this.options.radius });
      else if (this.kind === 'circleMarker') this.shape = new api.CircleMarker({ ...style, center: point, radius: this.options.radius });
      else {
        const icon = this.options.icon;
        let offset: AMap.Pixel | undefined;
        if (icon) {
          const content = document.createElement('div');
          content.className = icon.className ?? '';
          content.innerHTML = DOMPurify.sanitize(icon.html);
          if (icon.iconSize) {
            content.style.width = `${icon.iconSize[0]}px`;
            content.style.height = `${icon.iconSize[1]}px`;
          }
          const [x, y] = icon.iconAnchor ?? [0, 0];
          offset = new api.Pixel(-x, -y);
          this.markerContent = content;
        }
        this.shape = new api.Marker({ position: point, content: this.markerContent, offset,
          bubble: false, clickable: this.options.interactive !== false, zIndex: this.options.zIndexOffset });
      }
      for (const [name, listener] of this.listeners) this.attach(name, listener);
    }
    map.native.add(this.shape);
    map.addLayer(this);
    return this;
  }

  private attach(name: ShapeEvent, listener: Listener) {
    this.shape?.on(name, (event: { lnglat?: AMap.LngLat }) => {
      const point = this.points[0];
      if (event.lnglat) listener(eventPoint(event));
      else if (point) {
        const [lng, lat] = coordinate(point);
        listener({ latlng: { lat, lng } });
      }
    });
  }
  on(name: ShapeEvent, listener: Listener) {
    this.listeners.push([name, listener]);
    if (this.shape) this.attach(name, listener);
    return this;
  }
  bindPopup(html: string, options: PopupOptions = {}) {
    this.popupContent = { html, options };
    return this.on('click', (event) => this.openPopup(event.latlng));
  }
  openPopup(position?: LatLngExpression) {
    if (this.popupContent && this.points.length) {
      this.map?.popup(this, position ?? this.points[Math.floor(this.points.length / 2)]!,
        this.popupContent.html, this.popupContent.options);
    }
    return this;
  }
  closePopup() { this.map?.closePopup(); return this; }
  bindTooltip(html: string, options: PopupOptions = {}) {
    this.on('mouseover', (event) => this.map?.popup(this, event.latlng, html, options, true));
    return this.on('mouseout', () => this.closeTooltip());
  }
  closeTooltip() { this.map?.closeTooltip(this); return this; }
  bringToFront() {
    if (this.shape && 'setzIndex' in this.shape) this.shape.setzIndex(600);
    else if (this.shape && 'setOptions' in this.shape) this.shape.setOptions({ zIndex: 600 });
    return this;
  }
  setStyle(options: LayerOptions) {
    Object.assign(this.options, options);
    if (this.shape && 'setOptions' in this.shape) this.shape.setOptions(styleOptions(this.options));
    return this;
  }
  getElement() { return this.markerContent; }
  setOpacity(value: number) {
    if (this.markerContent) this.markerContent.style.opacity = String(value);
    return this;
  }
  setLatLng(point: LatLngExpression) {
    this.points[0] = point;
    if (this.shape && 'setPosition' in this.shape) this.shape.setPosition(coordinate(point));
    return this;
  }
  getLatLng() { return this.points[0]!; }
  getBounds() {
    return this.kind === 'circle'
      ? this.circleBounds()
      : latLngBounds(this.points);
  }
  private circleBounds() {
    const [lng, lat] = coordinate(this.points[0]!);
    const deltaLat = (this.options.radius ?? 0) / 111320;
    const deltaLng = deltaLat / Math.max(.01, Math.cos(lat * Math.PI / 180));
    return latLngBounds([[lat - deltaLat, lng - deltaLng], [lat + deltaLat, lng + deltaLng]]);
  }
}

export type { Layer };
export type Polyline = Layer;
export type Marker = Layer;
export type Circle = Layer;
export type CircleMarker = Layer;
export const divIcon = (options: IconOptions) => options;
export const marker = (point: LatLngExpression, options?: LayerOptions) => new Layer('marker', [point], options);
export const polyline = (points: LatLngExpression[], options?: LayerOptions) => new Layer('polyline', points, options);
export const circle = (point: LatLngExpression, options?: LayerOptions) => new Layer('circle', [point], options);
export const circleMarker = (point: LatLngExpression, options?: LayerOptions) => new Layer('circleMarker', [point], options);
