export const historySkillId = 'history-business-quality';
export const historyProjectName = '历史业务质量分析';
export interface HistoryInput { plate: string; plateColor?: string; start: string; end: string; source: string; row: number }
export interface HistoryPoint { at: string; lng: number; lat: number; km: number | null; speed?: number | null; direction?: number | null; location: string; stop: number; stopStartTime?: string; stopEndTime?: string; offline: number }
export interface HistoryVehicle extends HistoryInput { id: string; projectId: string; taskId: string; points: HistoryPoint[]; queriedAt?: string; mileage?: number | null; error: string }
export interface HistorySubmission {
  businessType?: string; businessKey?: string; businessInput?: { vehicles: { vehicleNo: string; plateColor: string; startTime: string; endTime: string }[] };
  submittedCount: number; rejectedCount: number; rejectedVehicles: HistoryIssue[]; acceptedIds: string[];
}
export interface HistoryRun { id: string; started: number; finished: number; status: 'running' | 'completed' | 'stopped' | 'failed'; processed: number; phase?: number; submission?: HistorySubmission }
export interface HistoryTask { example?: boolean; id: string; projectId: string; name: string; created: number; vehicleIds: string[]; runs: HistoryRun[]; plateColor?: string; rejectedVehicles?: HistoryIssue[] }
export interface HistoryIssue { source: string; row: number; reason: string; plate?: string }
