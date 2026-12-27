import { TrainFront, CarFront, Bike, Footprints, Scale, Timer, Flame } from 'lucide-react'
import type { Settings } from './types'
export const modes = {
  transit: { name: '公交', Icon: TrainFront },
  driving: { name: '驾车', Icon: CarFront },
  riding: { name: '骑行', Icon: Bike },
  walking: { name: '步行', Icon: Footprints },
}
export const scenes = {
  food: ['🍜', '干饭聚餐'],
  coffee: ['☕', '咖啡微醺'],
  shopping: ['🛍️', '逛街出片'],
  games: ['🎮', '桌游剧本杀'],
  park: ['🌳', '公园散步'],
}
export const preferences = {
  fair: { name: '公平优先', Icon: Scale, info: '优先缩小最长与最短耗时的差距' },
  fast: { name: '总耗时短', Icon: Timer, info: '优先降低全员通勤总时长' },
  hot: { name: '人气优先', Icon: Flame, info: '综合商圈热度与出行成本' },
}
export const keys = <T extends object>(x: T) => Object.keys(x) as Array<keyof T>
export const defaults: Settings = {
  key: '',
  security: '',
  city: '南京',
  provider: 'openai',
  endpoint: '',
  model: '',
  llmKey: '',
}
export function config(): Settings {
  try {
    return { ...defaults, ...JSON.parse(sessionStorage.getItem('wwg-settings') || '{}') }
  } catch {
    return defaults
  }
}
