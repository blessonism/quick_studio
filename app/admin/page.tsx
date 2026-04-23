import type { Metadata } from 'next'

import { AdminConsole } from '@/components/admin-console'

export const metadata: Metadata = {
  title: '管理台 - Quick Studio',
  description: '管理 Quick Studio 的站点级输入项、协议开关和默认值',
}

export default function AdminPage() {
  return <AdminConsole />
}
