export type CitizenAction =
  'sleep' | 'commute' | 'work' | 'lunch' | 'leisure' | 'home' | 'eat' | 'evacuate' | 'respond';
export type CrisisLevel = 'none' | 'minor' | 'warning' | 'severe' | 'disaster';

export interface PositionComponent {
  x: number;
  z: number;
}
export interface VelocityComponent {
  x: number;
  z: number;
}
export interface PlayerComponent {
  coins: number;
  charge: number;
}
export interface InputComponent {
  x: number;
  z: number;
  charging: boolean;
}
export interface VaultComponent {
  pressure: number;
  bombs: number;
  bustP: number;
}
export interface CrisisComponent {
  active: boolean;
  severity: number;
  level: CrisisLevel;
  resolved?: boolean;
  disaster?: boolean;
}
export interface CitizenComponent {
  hunger: number;
  energy: number;
  action: CitizenAction;
}
export interface LandmarkComponent {
  name: string;
  discovered: boolean;
}

export interface ComponentMap {
  position: PositionComponent;
  velocity: VelocityComponent;
  player: PlayerComponent;
  input: InputComponent;
  vault: VaultComponent;
  crisis: CrisisComponent;
  citizen: CitizenComponent;
  landmark: LandmarkComponent;
}
export type ComponentKey = keyof ComponentMap;
