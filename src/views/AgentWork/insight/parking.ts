import { day, midnight, minute, origin, type Trip } from '../waste/records';
import { duration } from '../waste/risk';
import { caseEvidence, sampleOrder } from './sample';
import { anchor, distance } from './assessment';
import type { Point, RiskPlace } from './model';

export type Stop = {
  id:string; order:string; route:string; plate:string; at:number; minutes:number; position:Point; archived?:boolean;
};

export function plantStops(trips:Trip[], now:number) {
  const records:Stop[] = [];
  for (const trip of trips) {
    const e = trip.stop;
    if (!e?.position || e.occurredAt < trip.depart || e.occurredAt > now) continue;
    records.push({ id:e.id, order:trip.id, route:origin.name + ' → ' + trip.receiver.name, plate:trip.plate,
      at:e.occurredAt, minutes:duration(trip,now), position:[e.position.lon,e.position.lat] });
  }
  const order = sampleOrder(now);
  const data = caseEvidence(Date.parse(order.startTime.replace(' ', 'T') + ':00+08:00'));
  for (const e of data.observations) {
    if (e.kind !== '停车' || e.proof || !anchor(e)) continue;
    records.push({ id:e.id, order:order.id, route:order.route, plate:e.plate, at:e.from, minutes:(e.to-e.from)/minute, position:anchor(e) });
  }
  // Archived stop events have no full waybill and must not affect dispatch or weighing totals.
  const archive: [string,string,number,number,number,Point][] = [
    ['GF-H052','苏A59612',6,810,17,[118.96721,32.16621]],
    ['GF-H038','苏A58217',18,644,32,[118.96673,32.16624]],
    ['GF-H038','苏A58217',18,707,12,[118.96764,32.16618]],
    ['GF-H019','苏A59322',44,832,21,[118.96706,32.16615]],
    ['GF-H003','苏A59322',78,742,30,[118.96731,32.16614]],
  ];
  for (const [id,plate,days,offset,minutes,position] of archive) {
    records.push({ id:id+'-'+offset, order:id, route:order.route, plate, at:midnight(now)-days*day+offset*minute, minutes, position, archived:true });
  }
  return records;
}

export function stopsAt(site:RiskPlace, records:Stop[], now:number, recent:boolean) {
  const seen = new Set<string>();
  return records.filter(e => {
    const key = e.order + ':' + e.id;
    if (site.route !== e.route || seen.has(key) || e.at > now || e.minutes <= 0 ||
      (recent && e.at < midnight(now)-29*day) || distance(site.position,e.position) > site.radius) return false;
    seen.add(key);
    return true;
  }).sort((a,b)=>b.at-a.at);
}
