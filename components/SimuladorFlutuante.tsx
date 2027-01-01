'use client'

// ============================================
// TESTAR A IARA
// ============================================
// Botão no fim de toda página do painel, que abre o simulador de conversa.
//
// Antes o simulador só existia dentro da aba Atendimento, e testar a IARA
// exigia navegar até lá ou conectar um WhatsApp de verdade. Aqui ele roda com
// a configuração salva da clínica — ou seja, exatamente como a IARA responde
// para as pacientes, com a voz e tudo.

import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { MessageCircle } from 'lucide-react'
import SimulatorDrawer from './tools/SimulatorDrawer'
import { useT } from './IdiomaProvider'

export default function TestarIara() {
    const [aberto, setAberto] = useState(false), [abriu, setAbriu] = useState(false)
    const { t } = useT()

    // O botão usa o nome que a clínica deu à assistente. Se ela batizou de
    // "Nicole", o menu e o botão precisam dizer Nicole — chamar de IARA no
    // botão e de Nicole no resto do painel confunde a profissional.
    const [nomeIA, setNomeIA] = useState('')

    useEffect(() => {
        fetch('/api/clinica')
            .then(r => r.json())
            .then(d => { if (d?.nomeAssistente) setNomeIA(d.nomeAssistente) })
            .catch(() => { })
    }, [])

    return (
        <>
            <div className="mt-6 flex justify-end">
                <button
                    type="button"
                    onClick={() => { setAbriu(true); setAberto(true) }}
                    className="testar-iara inline-flex items-center gap-2 rounded-full px-5 min-h-[44px] cursor-pointer"
                    style={{ background: 'linear-gradient(135deg, var(--destaque-fundo), var(--destaque-escuro))', color: '#fff' }}
                >
                    <MessageCircle size={17} />
                    <span className="text-[13px] font-semibold">{nomeIA ? t('Testar {nome}', { nome: nomeIA }) : t('Testar a IARA')}</span>
                </button>
            </div>

            {/* fora do <main>, que tem camada própria e deixaria a barra de cima por cima da conversa */}
            {abriu && createPortal(<SimulatorDrawer isOpen={aberto} onClose={() => setAberto(false)} nomeIA={nomeIA} />, document.body)}
        </>
    )
}
