'use client'

import { useState } from 'react'
import { FileText, Wand2, Copy, Download, Hash, Clock } from 'lucide-react'
import { useFeatureLimit } from '@/hooks/useFeatureLimit'
import FeatureLimitBanner from '@/components/FeatureLimitBanner'

export default function RoteirosTool() {
    const [assunto, setAssunto] = useState('')
    const [estilo, setEstilo] = useState('educativo')
    const [gerando, setGerando] = useState(false)
    const [roteiro, setRoteiro] = useState('')
    const feature = useFeatureLimit('roteiros')

    const handleGerar = async () => {
        if (!assunto.trim()) return
        if (!feature.permitido) { alert('Você atingiu o limite de roteiros grátis este mês! Faça upgrade para criar mais.'); return }
        setGerando(true)
        try {
            const res = await fetch('/api/gerar-conteudo', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tipo: 'roteiro', assunto, formato: estilo === 'educativo' ? 'reels' : estilo })
            })
            const data = await res.json()
            if (data.sucesso) {
                setRoteiro(data.conteudo)
                feature.increment()
            } else {
                alert(data.error || 'Erro ao gerar roteiro')
            }
        } catch (err) {
            alert('Erro de conexão. Tente novamente.')
        } finally {
            setGerando(false)
        }
    }

    return (
        <div className="space-y-6">
            <FeatureLimitBanner {...feature} />
            {/* Criar roteiro */}
            <div className="glass-card p-6">
                <h3 className="font-semibold text-principal mb-4 flex items-center gap-2">
                    <FileText size={16} className="text-destaque-texto" />
                    Criar Roteiro de Reels
                </h3>
                <div className="space-y-4">
                    <div>
                        <label className="text-sm font-medium text-principal mb-1.5 block">Sobre o que é o Reels?</label>
                        <input
                            className="input-field"
                            value={assunto}
                            onChange={(e) => setAssunto(e.target.value)}
                            placeholder="Ex: Dica sobre micropigmentação, antes e depois, bastidores do estúdio..."
                        />
                    </div>
                    <div>
                        <label className="text-sm font-medium text-principal mb-1.5 block">Estilo</label>
                        <select className="input-field" value={estilo} onChange={(e) => setEstilo(e.target.value)}>
                            <option value="educativo">📚 Educativo (Dica/Tutorial)</option>
                            <option value="antes-depois">✨ Antes e Depois</option>
                            <option value="bastidores">🎥 Bastidores do estúdio</option>
                            <option value="depoimento">💬 Depoimento de cliente</option>
                            <option value="trend">🔥 Trend do momento</option>
                        </select>
                    </div>
                </div>
                <button
                    onClick={handleGerar}
                    disabled={gerando || !assunto.trim()}
                    className="btn-primary flex items-center gap-2 mt-4 disabled:opacity-50"
                >
                    {gerando ? (
                        <>
                            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            Criando roteiro...
                        </>
                    ) : (
                        <>
                            <Wand2 size={16} /> Gerar Roteiro
                        </>
                    )}
                </button>
            </div>

            {/* Roteiro gerado */}
            {roteiro && (
                <div className="glass-card p-6 animate-fade-in">
                    <div className="flex items-center justify-between mb-4">
                        <h3 className="font-semibold text-principal">📝 Roteiro Pronto!</h3>
                        <div className="flex gap-2">
                            <button
                                onClick={() => navigator.clipboard.writeText(roteiro)}
                                className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1"
                            >
                                <Copy size={12} /> Copiar
                            </button>
                            <button className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1">
                                <Download size={12} /> PDF
                            </button>
                        </div>
                    </div>
                    <div className="p-5 bg-suave rounded-2xl">
                        <pre className="text-sm text-principal whitespace-pre-wrap font-sans leading-relaxed">
                            {roteiro}
                        </pre>
                    </div>
                    <div className="flex gap-3 mt-4">
                        <button onClick={() => { setRoteiro(''); setAssunto('') }} className="btn-secondary">
                            Gerar outro
                        </button>
                    </div>
                </div>
            )}

            {/* Roteiros anteriores */}
            <div className="glass-card p-6">
                <h3 className="font-semibold text-principal mb-4">📁 Meus Roteiros</h3>
                <div className="space-y-2">
                    {['Dica de Micropigmentação', 'Trend: Get Ready With Me', 'Bastidores do estúdio'].map((r, i) => (
                        <div key={i} className="flex items-center justify-between p-3 bg-suave rounded-xl hover:bg-verde-agua transition-colors cursor-pointer">
                            <div className="flex items-center gap-3">
                                <FileText size={16} className="text-destaque-texto" />
                                <div>
                                    <p className="text-sm font-medium text-principal">{r}</p>
                                    <p className="text-xs text-secundario flex items-center gap-2">
                                        <Clock size={10} /> {i + 1} dia atrás
                                        <Hash size={10} /> 15-30s
                                    </p>
                                </div>
                            </div>
                            <Copy size={14} className="text-secundario hover:text-destaque-texto" />
                        </div>
                    ))}
                </div>
            </div>
        </div>
    )
}
