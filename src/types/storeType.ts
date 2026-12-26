export interface PrizeWin {
  prizeId: string
  prizeName: string
  time: string
}

export interface IPersonConfig {
  id: number
  uid: string
  name: string
  department: string
  identity: string
  avatar: string
  x: number
  y: number
  createTime: string
  updateTime: string
  wins: PrizeWin[]
}
export interface Separate {
  id: string
  count: number
  isUsedCount: number
}
export interface IPrizeConfig {
  id: string
  name: string
  sort: number
  isAll: boolean
  count: number
  isUsedCount: number
  picture: {
    id: string | number
    name: string
    url: string
  }
  separateCount: {
    enable: boolean
    countList: Separate[]
  }
  desc: string
  isShow: boolean
  isUsed: boolean
  frequency: number
}
export interface IMusic {
  id: string
  name: string
  url: string
}

export interface IImage {
  id: string
  name: string
  url: string
}

export type DrawAuditAction
  = | 'void_round'
    | 'void_winner'
    | 'redraw_winner'
    | 'revoke_winner'
    | 'revoke_all'
    | 'delete_winner'

export interface IDrawAuditEntry {
  id: string
  time: string
  action: DrawAuditAction
  prizeId: string
  prizeName: string
  winners: Array<{ uid: string, name: string }>
}
