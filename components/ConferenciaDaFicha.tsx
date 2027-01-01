'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, HelpCircle, RefreshCw } from 'lucide-react'
import { useT } from '@/components/IdiomaProvider'

type Estado = 'conferindo' | 'original' | 'alterada' | 'sem_conferencia' | 'erro'

const TELA: Record<Estado, { titulo: string; texto: string; cor: string; Icone: typeof CheckCircle2 }> = {
    conferindo: { titulo: 'Conferindo a ficha…', texto: '', cor: 'text-apagado', Icone: RefreshCw },
    original: { titulo: 'Documento original', texto: 'As respostas, a foto e a assinatura não mudaram.', cor: 'text-green-600', Icone: CheckCircle2 },
    alterada: { titulo: 'Documento alterado', texto: 'O conteúdo não é o mesmo que foi assinado.', cor: 'text-red-600', Icone: AlertTriangle },
    sem_conferencia: { titulo: 'Sem conferência', texto: 'Ficha antiga: não dá para confirmar se algo mudou depois da assinatura.', cor: 'text-amber-600', Icone: HelpCircle },
    erro: { titulo: 'Não foi conferida', texto: 'A conferência falhou.', cor: 'text-amber-600', Icone: HelpCircle },
}

/** Refaz a conta do código da ficha no servidor e mostra o resultado de verdade. */
export default function ConferenciaDaFicha({ fichaId }: { fichaId: string }) {
    const { t } = useT()
    const [resposta, setResposta] = useState<{ fichaId: string; estado: Estado } | null>(null)
    const [tentativa, setTentativa] = useState(0)

    useEffect(() => {
        let vivo = true
        fetch(`/api/anamnese/fichas/${fichaId}/conferir`, { cache: 'no-store' })
            .then(async r => {
                const d = await r.json()
                if (!r.ok || !['original', 'alterada', 'sem_conferencia'].includes(d.resultado)) throw new Error(d.error || `Resposta ${r.status}`)
                return d.resultado as Estado
            })
            .catch(err => {
                console.error('[Conferência da ficha] Falhou:', err)
                return 'erro' as Estado
            })
            .then(estado => { if (vivo) setResposta({ fichaId, estado }) })
        return () => { vivo = false }
    }, [fichaId, tentativa])

    const estado = resposta?.fichaId === fichaId ? resposta.estado : 'conferindo'
    const { titulo, texto, cor, Icone } = TELA[estado]

    return (
        <div role="status" data-conferencia={estado} className={`flex items-start gap-1.5 text-left ${cor}`}>
            <Icone size={14} className={`shrink-0 mt-px ${estado === 'conferindo' ? 'animate-spin' : ''}`} />
            <div className="text-[10px] leading-snug">
                <p className="font-bold">{t(titulo)}</p>
                {texto && <p>{t(texto)}</p>}
                {estado === 'erro' && (
                    <button type="button" onClick={() => { setResposta(null); setTentativa(n => n + 1) }} className="underline font-bold print:hidden">
                        {t('Tentar de novo')}
                    </button>
                )}
            </div>
        </div>
    )
}
