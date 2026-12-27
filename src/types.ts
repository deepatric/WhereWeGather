export type Point = [number, number]
export type Mode = 'transit' | 'driving' | 'riding' | 'walking'
export type Scene = 'food' | 'coffee' | 'shopping' | 'games' | 'park'
export type Preference = 'fair' | 'fast' | 'hot'
export interface Place {
  name: string
  point: Point
  address?: string
  city?: string
  poiId?: string
}
export interface Member {
  id: string
  name: string
  color: string
  emoji: string
  origin: Place
  mode: Mode
}
export interface Hub extends Place {
  popularity: number
}
export interface Route {
  minutes: number
  transfers: number
  distance: number
  path?: Point[]
  paths?: Point[][]
  lines?: string[]
}
export interface Venue extends Place {
  rating?: number
  price?: number
  distance: number
  tags: string[]
  popularity: number
  fit: number
  rank?: number
  coupon?: string
  walkVerified?: boolean
  signature?: string[]
  sourceUrl?: string
  sourceLabel?: string
}
export interface Candidate extends Hub {
  routes: Route[]
  mean: number
  max: number
  min: number
  sigma: number
  score: number
  cost: number
}
export interface Settings {
  key: string
  security: string
  serviceHost?: string
  llmProxy?: string
  city: string
  provider: 'openai' | 'gemini'
  endpoint: string
  model: string
  llmKey: string
}
export interface Plan {
  members: Member[]
  scene: Scene
  preference: Preference
  candidates: Candidate[]
  live: boolean
  city: string
}
