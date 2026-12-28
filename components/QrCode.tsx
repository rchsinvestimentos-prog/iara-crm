'use client'

import { useMemo } from 'react'
import { gradeDoQr } from '@/lib/qrcode'

export default function QrCode({ texto, titulo, className, semQr = 'Abra este mesmo link no celular.' }: { texto: string; titulo: string; className?: string; semQr?: string }) {
    const grade = useMemo(() => gradeDoQr(texto), [texto])
    if (!grade) return <p className="text-[10px] text-slate-500 p-2 text-center">{semQr}</p>
    const lado = grade.length + 4
    const desenho = grade.flatMap((linha, y) => linha.map((escuro, x) => (escuro ? `M${x + 2} ${y + 2}h1v1h-1z` : ''))).join('')
    return (
        <svg role="img" aria-label={titulo} viewBox={`0 0 ${lado} ${lado}`} className={className}>
            <rect width={lado} height={lado} fill="#fff" />
            <path d={desenho} fill="#000" />
        </svg>
    )
}
