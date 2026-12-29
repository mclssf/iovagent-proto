import type { VehicleLookup } from './types';

export const lookupCompanyVehicle: VehicleLookup = async query => {
  const response = await fetch('/__daka-local/vehicle-query', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(query),
    mode: 'same-origin', cache: 'no-store', redirect: 'error',
  });
  if (response.status === 400 && query.kind === 'track') {
    return { title: `${query.plate} · 时间范围有误`, body: '查询结束时间不能晚于当前时间，请调整后重试。' };
  }
  if (!response.ok) throw new Error('Vehicle service unavailable');
  const answer = await response.json();
  if (typeof answer?.title !== 'string' || typeof answer?.body !== 'string') throw new Error('Invalid vehicle answer');
  return answer;
};
