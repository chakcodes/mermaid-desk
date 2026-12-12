import { unzlibSync } from 'fflate'
import type { DocumentSnapshot } from './backup'

export const starter = `flowchart TD
    A([提交需求]) --> B[制定方案]
    B --> C{评审通过？}

    C -->|通过| D[开发与测试]
    C -->|修改| E[调整方案]
    E --> B

    D --> F[灰度发布]
    F --> G([正式上线])

    classDef start fill:#6848dd,color:#fff,stroke:#6043cc
    classDef check fill:#fff1d8,color:#924b0d,stroke:#e5a54a
    classDef done fill:#d5f7ec,color:#096c5e,stroke:#3eb8a1
    class A start
    class C check
    class G done`

export const sampleNames: Record<string, string> = {
  Flowchart: '流程图',
  Sequence: '时序图',
  Gantt: '甘特图',
  Class: '类图',
  State: '状态图',
  ER: '实体关系图',
  'Entity Relationship': '实体关系图',
  Mindmap: '思维导图',
  Pie: '饼图',
  Timeline: '时间线',
  'Git Graph': 'Git 分支图',
  Git: 'Git 分支图',
  C4: 'C4 架构图',
  Architecture: '架构图',
  Kanban: '看板',
  'User Journey': '用户旅程图',
  Sankey: '桑基图',
  Block: '区块图',
  Quadrant: '象限图',
  XY: '坐标图',
  Radar: '雷达图',
  'Use Case': '用例图',
  Swimlane: '泳道图',
  Venn: '韦恩图',
  Packet: '数据包',
  Treemap: '矩形树图'
}

export function readLink(input: string): string {
  // Decode the payload only. Never follow a link or load a remote configuration.
  let hash = input.trim().split('#').at(-1) || ''
  const compressed = hash.startsWith('pako:')
  hash = hash
    .replace(/^(pako|base64):/, '')
    .replaceAll('-', '+')
    .replaceAll('_', '/')
  if (hash.length > 1_500_000) throw Error('链接过长')
  const bytes = Uint8Array.from(atob(hash), (c) => c.charCodeAt(0))
  const data = compressed ? unzlibSync(bytes, { out: new Uint8Array(2_000_001) }) : bytes
  if (data.length > 2_000_000) throw Error('图表过大')
  const { code } = JSON.parse(new TextDecoder().decode(data))
  if (typeof code !== 'string' || !code.trim()) throw Error('未找到图表')
  return code
}

function snapshot(value: unknown): value is DocumentSnapshot {
  const s = value as DocumentSnapshot
  return !!s && typeof s.name === 'string' && typeof s.code === 'string' && Number.isFinite(s.timestamp)
}
type LocalStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export class LocalHistory {
  private storage: LocalStore
  constructor(storage: LocalStore) {
    this.storage = storage
  }
  list(): DocumentSnapshot[] {
    try {
      const list: unknown = JSON.parse(this.storage.getItem('history-v1') ?? '[]')
      return Array.isArray(list) ? list.filter(snapshot) : []
    } catch {
      return []
    }
  }
  remember(doc: DocumentSnapshot) {
    if (!doc.code.trim()) return
    const keep = this.list().filter((v) => v.name !== doc.name || v.code !== doc.code)
    keep.unshift(doc)
    let size = 0
    const bounded = keep.slice(0, 30).filter((d, i) => {
      size += d.code.length
      return i === 0 || size <= 900000
    })
    this.storage.setItem('history-v1', JSON.stringify(bounded))
  }
  draft(): DocumentSnapshot | null {
    try {
      const value = JSON.parse(this.storage.getItem('draft-v1') ?? 'null')
      return snapshot(value) ? value : null
    } catch {
      return null
    }
  }
  writeDraft(value: DocumentSnapshot | null) {
    if (value) this.storage.setItem('draft-v1', JSON.stringify(value))
    else this.storage.removeItem('draft-v1')
  }
  clear() {
    this.storage.removeItem('history-v1')
  }
}
