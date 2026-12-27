import { useState } from 'react'
import type { Member } from '../types'

const files: Record<string, string> = {
  '🦊': 'fox',
  '🐳': 'spouting_whale',
  '🐱': 'cat_face',
  '🐸': 'frog',
  '🐼': 'panda',
  '🐰': 'rabbit_face',
  '🐯': 'tiger_face',
  '🐨': 'koala',
  '🐶': 'dog_face',
  '🐻': 'bear',
  '🐹': 'hamster',
  '🐷': 'pig_face',
}
export const emojis = Object.keys(files)
export const faceAsset = (emoji: string) => (files[emoji] ? './emoji/' + files[emoji] + '.png' : undefined)
export const colors = ['#FF6B6B', '#48A0FF', '#FACC15', '#22C59A', '#FB70BC', '#FF9642']
export function Face({ emoji }: { emoji: string }) {
  const [fail, setFail] = useState(false)
  const src = faceAsset(emoji)
  return src && !fail ? (
    <img draggable="false" alt={emoji} src={src} onError={() => setFail(true)} />
  ) : (
    <span>{emoji}</span>
  )
}
export function Avatar({ member }: { member: Member }) {
  return (
    <span className="avatar" style={{ background: member.color + '37' }}>
      <Face emoji={member.emoji} />
    </span>
  )
}
export function newMember(members: Member[]): Member {
  const emoji = emojis.filter((x) => !members.some((m) => m.emoji === x))
  const names = ['小宇', '桃桃', '阿北', '大熊', '可乐', '旺仔', '小满', '麦芽', '星星', '小野'].filter(
    (n) => !members.some((m) => m.name === n),
  )
  return {
    id: Date.now().toString(),
    color: colors.find((x) => !members.some((m) => m.color === x))!,
    mode: 'transit',
    emoji: emoji[Math.floor(Math.random() * emoji.length)],
    name: names[Math.floor(Math.random() * names.length)],
    origin: { name: '', point: [0, 0] },
  }
}
