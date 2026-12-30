import { allDispatches } from '@/views/Dispatch/dispatchScenarios';
import type { IssueGroup, MonitoredOrder } from './types';

export interface DriverContact {
  plate: string;
  name: string;
  phone?: string;
  orderIds: string[];
}

const samplePlates = [...new Set(allDispatches.flatMap(dispatch => dispatch.plate.split('、')))];

export function contactsFor(group: { issues: Pick<IssueGroup['issues'][number], 'orderId' | 'driverPlate'>[] }, orders: MonitoredOrder[]): DriverContact[] {
  const byId = new Map(orders.map(order => [order.id, order]));
  const contacts = new Map<string, DriverContact>();
  for (const issue of group.issues) {
    const order = byId.get(issue.orderId);
    if (!order) continue;
    const dispatch = allDispatches.find(item => item.id === order.dispatchId);
    const plates = issue.driverPlate ? [issue.driverPlate] : order.plate.split('、').filter(Boolean);
    for (const plate of plates) {
      const vehicleIndex = dispatch?.plate.split('、').indexOf(plate) ?? -1;
      const name = vehicleIndex >= 0 ? dispatch?.driver.split('、')[vehicleIndex] : undefined;
      const index = samplePlates.indexOf(plate);
      const contact = contacts.get(plate) ?? { plate, name: name || (!dispatch ? order.driver : undefined) || '司机待核实',
        phone: dispatch && name && index >= 0 ? `000 0000 ${String(101 + index).padStart(4, '0')}` : undefined, orderIds: [] };
      if (!contact.orderIds.includes(order.id)) contact.orderIds.push(order.id);
      contacts.set(plate, contact);
    }
  }
  return [...contacts.values()];
}
