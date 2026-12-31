'use client'

import { erroNoPreco, precoParaSalvar, textoDoPreco, tipoDoValor, valorInicialDoForm, type TipoValor } from '@/lib/preco-procedimento'
import { simboloMoeda } from '@/lib/paises-endereco'
import { useState, useEffect } from 'react'
import {
    Plus, Trash2, Edit3, Save, X, Loader2,
    Stethoscope, DollarSign, Clock, ChevronDown, ChevronUp, Users, UserPlus
} from 'lucide-react'
import AnexosProcedimento from '@/components/tools/AnexosProcedimento'
import { comCampo, doCampo, TextoEmIdiomas, velhasDoCampo } from '@/components/IdiomaDaPaciente'
import type { Lingua, Traducoes } from '@/lib/lingua'
import { confirmar } from '@/lib/dentro'

interface ProfissionalInfo {
    id: string; nome: string; tratamento: string | null
}

interface Procedimento {
    id: number
    nome: string
    valor: number
    valorMin?: number | null
    valorMax?: number | null
    desconto: number
    parcelas: number | null
    duracao: number | null
    descricao: string | null
    posProcedimento: string | null
    profissionalIds: string[]
    profissionalId: string | null
    profissionaisInfo: ProfissionalInfo[]
    traducoes?: Traducoes
}

interface ProfissionalSimples {
    id: string; nome: string; tratamento: string | null
    bio: string | null; especialidade: string | null; fotoUrl: string | null
}

export default function MeusProcedimentosPage() {
    const [procs, setProcs] = useState<Procedimento[]>([])
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [editId, setEditId] = useState<number | null>(null)
    const [showForm, setShowForm] = useState(false)
    const [expandedId, setExpandedId] = useState<number | null>(null)
    const [acabouDeCriar, setAcabouDeCriar] = useState(false)

    // Equipe
    const [comEquipe, setComEquipe] = useState(false)
    const [profissionais, setProfissionais] = useState<ProfissionalSimples[]>([])
    const [loadingProfs, setLoadingProfs] = useState(false)
    const [showProfForm, setShowProfForm] = useState(false)
    const [savingProf, setSavingProf] = useState(false)
    const [profForm, setProfForm] = useState({ nome: '', tratamento: '', bio: '', especialidade: '' })
    const [editProfId, setEditProfId] = useState<string | null>(null)

    // Form state
    const [form, setForm] = useState({
        nome: '', valor: '', desconto: '', parcelas: '',
        duracao: '', descricao: '', posProcedimento: '',
        profissionalIds: [] as string[],
        tipoValor: 'fixo' as TipoValor, valorAte: '', traducoes: {} as Traducoes,
    })
    // Moeda da clínica (Espanha = €). Antes a tela mostrava R$ para todas.
    const [moeda, setMoeda] = useState('R$')
    const [idiomaClinica, setIdiomaClinica] = useState<string | null>(null)
    const emIdiomas = (campo: 'nome' | 'descricao' | 'posProcedimento') => ({
        idiomaClinica, original: form[campo], className: 'input-field', traducoes: doCampo(form.traducoes, campo), velhas: velhasDoCampo(form.traducoes, campo, form[campo]),
        onMudar: (l: Lingua, texto: string) => setForm(f => ({ ...f, traducoes: comCampo(f.traducoes, l, campo, texto, f[campo]) })),
    })
    useEffect(() => {
        fetch('/api/clinica').then(r => (r.ok ? r.json() : null)).then(d => { if (d?.moeda) setMoeda(simboloMoeda(d.moeda)); if (d?.idioma) setIdiomaClinica(d.idioma) }).catch(() => {})
    }, [])

    const resetForm = () => {
        setForm({ nome: '', valor: '', desconto: '', parcelas: '', duracao: '', descricao: '', posProcedimento: '', profissionalIds: [], tipoValor: 'fixo', valorAte: '', traducoes: {} })
        setEditId(null)
        setShowForm(false)
        setAcabouDeCriar(false)
    }

    const loadProcs = () => {
        fetch('/api/procedimentos')
            .then(r => r.json())
            .then(data => { if (Array.isArray(data)) setProcs(data) })
            .catch(console.error)
            .finally(() => setLoading(false))
    }

    const loadProfissionais = () => {
        setLoadingProfs(true)
        fetch('/api/clinica/profissionais')
            .then(r => r.json())
            .then(data => {
                const list = data.profissionais || []
                setProfissionais(list)
                if (list.length > 0) setComEquipe(true)
            })
            .catch(console.error)
            .finally(() => setLoadingProfs(false))
    }

    useEffect(() => { loadProcs(); loadProfissionais() }, [])

    const handleSubmit = async () => {
        if (!form.nome.trim()) return alert('Nome é obrigatório')
        const erroPreco = erroNoPreco(form.tipoValor, form.valor, form.valorAte)
        if (erroPreco) return alert(erroPreco)
        setSaving(true)

        const payload = {
            id: editId,
            nome: form.nome.trim(),
            // Manda sempre o tipo de preço junto, senão um "a partir de"
            // editado aqui continuava falando o valor antigo na IARA.
            ...precoParaSalvar(form.tipoValor, form.valor, form.valorAte),
            desconto: Number(form.desconto) || 0,
            parcelas: form.parcelas ? Number(form.parcelas) : null,
            // A API não aceita null aqui: com a duração em branco, criar ou
            // salvar dava "Dados inválidos". 0 é o que Configurar IARA manda.
            duracao: form.duracao ? Number(form.duracao) : 0,
            descricao: form.descricao || null,
            posProcedimento: form.posProcedimento || null,
            profissionalIds: comEquipe ? form.profissionalIds : [],
            traducoes: form.traducoes,
        }

        try {
            const res = await fetch('/api/procedimentos', {
                method: editId ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            })

            if (!res.ok) {
                const err = await res.json()
                alert(err.error || 'Erro ao salvar')
                return
            }

            // Procedimento novo: o formulário continua aberto, já editando,
            // para a clínica anexar as fotos sem ter de achar e abrir de novo.
            const criado = editId ? null : await res.json().catch(() => null)
            if (criado?.id) {
                setEditId(Number(criado.id))
                setAcabouDeCriar(true)
            } else {
                resetForm()
            }
            loadProcs()
        } catch (err) {
            console.error(err)
            alert('Erro ao salvar')
        } finally {
            setSaving(false)
        }
    }

    const handleEdit = (p: Procedimento) => {
        setForm({
            nome: p.nome,
            valor: String(valorInicialDoForm(p)),
            tipoValor: tipoDoValor(p),
            valorAte: tipoDoValor(p) === 'faixa' ? String(p.valorMax ?? '') : '',
            desconto: String(p.desconto),
            parcelas: p.parcelas ? String(p.parcelas) : '',
            duracao: p.duracao ? String(p.duracao) : '',
            descricao: p.descricao || '',
            posProcedimento: p.posProcedimento || '',
            profissionalIds: p.profissionalIds || [],
            traducoes: p.traducoes || {},
        })
        setEditId(p.id)
        setShowForm(true)
        setAcabouDeCriar(false)
    }

    const handleDelete = async (id: number) => {
        if (!(await confirmar('Deseja excluir este procedimento?'))) return
        try {
            await fetch(`/api/procedimentos?id=${id}`, { method: 'DELETE' })
            loadProcs()
        } catch (err) {
            console.error(err)
        }
    }

    // ===== Profissional CRUD =====
    const handleSaveProf = async () => {
        if (!profForm.nome.trim()) return alert('Nome é obrigatório')
        setSavingProf(true)
        try {
            const method = editProfId ? 'PUT' : 'POST'
            const body = {
                ...(editProfId ? { id: editProfId } : {}),
                nome: profForm.nome.trim(),
                tratamento: profForm.tratamento || null,
                bio: profForm.bio || null,
                especialidade: profForm.especialidade || null,
            }
            const res = await fetch('/api/clinica/profissionais', {
                method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
            })
            if (res.ok) {
                setShowProfForm(false); setEditProfId(null)
                setProfForm({ nome: '', tratamento: '', bio: '', especialidade: '' })
                loadProfissionais()
            } else {
                const err = await res.json()
                alert(err.error || 'Erro ao salvar')
            }
        } catch { alert('Erro de conexão') }
        setSavingProf(false)
    }

    const handleDeleteProf = async (id: string) => {
        if (!(await confirmar('Deseja remover este profissional?'))) return
        try {
            await fetch(`/api/clinica/profissionais?id=${id}`, { method: 'DELETE' })
            loadProfissionais()
            // Remover das seleções de procedimentos
            setForm(prev => ({ ...prev, profissionalIds: prev.profissionalIds.filter(pid => pid !== id) }))
        } catch { alert('Erro ao remover') }
    }

    const toggleProfInForm = (id: string) => {
        setForm(prev => ({
            ...prev,
            profissionalIds: prev.profissionalIds.includes(id)
                ? prev.profissionalIds.filter(pid => pid !== id)
                : [...prev.profissionalIds, id]
        }))
    }

    const TRATAMENTOS = [
        { value: '', label: 'Selecione...' },
        { value: 'Dra.', label: 'Dra.' },
        { value: 'Dr.', label: 'Dr.' },
        { value: 'Nutri', label: 'Nutri' },
        { value: 'nome', label: 'Pelo nome' },
    ]

    if (loading) {
        return (
            <div className="flex items-center justify-center h-64">
                <Loader2 className="animate-spin text-destaque-texto" size={24} />
            </div>
        )
    }

    return (
        <div className="max-w-3xl mx-auto p-6">
            {/* Header */}
            <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-3">
                    <Stethoscope size={28} className="text-destaque-texto" />
                    <div>
                        <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Meus Procedimentos</h1>
                        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{procs.length} procedimento{procs.length !== 1 ? 's' : ''} cadastrado{procs.length !== 1 ? 's' : ''}</p>
                    </div>
                </div>
                {!showForm && (
                    <button
                        onClick={() => { resetForm(); setShowForm(true) }}
                        className="btn-primary flex items-center gap-2 text-sm"
                    >
                        <Plus size={16} /> Novo
                    </button>
                )}
            </div>

            {/* ========== TOGGLE EQUIPE ========== */}
            <div className="glass-card p-4 mb-6">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: comEquipe ? 'color-mix(in srgb, var(--destaque) 15%, transparent)' : 'rgba(100,116,139,0.1)' }}>
                            <Users size={20} className={comEquipe ? 'text-destaque-texto' : 'text-apagado'} />
                        </div>
                        <div>
                            <p className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>Trabalho com equipe</p>
                            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                {comEquipe ? 'Cadastre sua equipe e vincule aos procedimentos' : 'Ative para cadastrar profissionais da sua clínica'}
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={() => setComEquipe(!comEquipe)}
                        style={{
                            width: 48, height: 26, borderRadius: 13, border: 'none', cursor: 'pointer', position: 'relative',
                            transition: 'background 0.2s',
                            background: comEquipe ? 'linear-gradient(135deg, var(--destaque-fundo), var(--destaque-escuro))' : 'var(--neutro)',
                        }}
                    >
                        <div style={{
                            width: 20, height: 20, borderRadius: '50%', background: '#fff', position: 'absolute', top: 3,
                            left: comEquipe ? 25 : 3, transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                        }} />
                    </button>
                </div>

                {/* Mini cadastro de profissionais */}
                {comEquipe && (
                    <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--border-default, var(--border-default))' }}>
                        <div className="flex items-center justify-between mb-3">
                            <p className="text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>
                                👩‍⚕️ Profissionais ({profissionais.length})
                            </p>
                            <button
                                onClick={() => { setShowProfForm(true); setEditProfId(null); setProfForm({ nome: '', tratamento: '', bio: '', especialidade: '' }) }}
                                className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg"
                                style={{ background: 'color-mix(in srgb, var(--forte) 8%, transparent)', color: 'var(--text-primary)', border: 'none', cursor: 'pointer' }}
                            >
                                <UserPlus size={14} /> Adicionar
                            </button>
                        </div>

                        {/* Form de profissional */}
                        {showProfForm && (
                            <div className="glass-card p-4 mb-3" style={{ border: '1px solid color-mix(in srgb, var(--destaque) 20%, transparent)' }}>
                                <div className="grid gap-3">
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Nome *</label>
                                            <input value={profForm.nome} onChange={e => setProfForm({ ...profForm, nome: e.target.value })} placeholder="Ex: Maria Silva" className="input-field" />
                                        </div>
                                        <div>
                                            <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Tratamento</label>
                                            <select value={profForm.tratamento} onChange={e => setProfForm({ ...profForm, tratamento: e.target.value })} className="input-field">
                                                {TRATAMENTOS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                                            </select>
                                        </div>
                                    </div>
                                    <div>
                                        <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Especialidade</label>
                                        <input value={profForm.especialidade} onChange={e => setProfForm({ ...profForm, especialidade: e.target.value })} placeholder="Ex: Harmonização Facial" className="input-field" />
                                    </div>
                                    <div>
                                        <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Bio</label>
                                        <textarea value={profForm.bio} onChange={e => setProfForm({ ...profForm, bio: e.target.value })} rows={2} placeholder="Breve descrição sobre o profissional..." className="input-field" />
                                    </div>
                                </div>
                                <div className="flex gap-2 mt-3">
                                    <button onClick={handleSaveProf} disabled={savingProf} className="btn-primary flex items-center gap-1 text-xs">
                                        {savingProf ? <Loader2 className="animate-spin" size={14} /> : <Save size={14} />}
                                        {editProfId ? 'Salvar' : 'Adicionar'}
                                    </button>
                                    <button onClick={() => { setShowProfForm(false); setEditProfId(null) }} className="btn-secondary text-xs">Cancelar</button>
                                </div>
                            </div>
                        )}

                        {/* Lista de profissionais */}
                        {loadingProfs ? (
                            <div className="text-center py-4"><Loader2 className="animate-spin text-destaque-texto mx-auto" size={18} /></div>
                        ) : profissionais.length === 0 ? (
                            <p className="text-center py-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                                Nenhum profissional cadastrado. Adicione sua equipe acima.
                            </p>
                        ) : (
                            <div className="space-y-2">
                                {profissionais.map(prof => (
                                    <div key={prof.id} className="flex items-center gap-3 p-3 rounded-xl" style={{ background: 'var(--bg-secondary, var(--bg-subtle))', border: '1px solid var(--border-default, var(--border-default))' }}>
                                        <div className="w-9 h-9 rounded-lg flex items-center justify-center text-sm font-bold text-white flex-shrink-0"
                                            style={{
                                                background: prof.fotoUrl ? `url(${prof.fotoUrl}) center/cover` : 'linear-gradient(135deg, var(--forte), var(--forte-claro))',
                                            }}>
                                            {!prof.fotoUrl && prof.nome.charAt(0).toUpperCase()}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="font-semibold text-sm truncate" style={{ color: 'var(--text-primary)' }}>
                                                {prof.tratamento && prof.tratamento !== 'nome' ? `${prof.tratamento} ` : ''}{prof.nome}
                                            </p>
                                            {prof.especialidade && <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{prof.especialidade}</p>}
                                        </div>
                                        <div className="flex gap-1 flex-shrink-0">
                                            <button onClick={() => {
                                                setEditProfId(prof.id)
                                                setProfForm({ nome: prof.nome, tratamento: prof.tratamento || '', bio: prof.bio || '', especialidade: prof.especialidade || '' })
                                                setShowProfForm(true)
                                            }} className="p-1.5 rounded-lg" style={{ color: 'var(--text-muted)' }}>
                                                <Edit3 size={14} />
                                            </button>
                                            <button onClick={() => handleDeleteProf(prof.id)} className="p-1.5 rounded-lg text-red-400 hover:text-red-500">
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* ========== FORM DE PROCEDIMENTO ========== */}
            {showForm && (
                <div className="glass-card p-5 mb-6">
                    <h2 className="font-semibold mb-4" style={{ color: 'var(--text-primary)' }}>{editId ? '✏️ Editar' : '➕ Novo'} Procedimento</h2>
                    <div className="space-y-3">
                        <div>
                            <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Nome *</label>
                            <TextoEmIdiomas {...emIdiomas('nome')}>
                                <input value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value })} placeholder="Ex: Toxina Botulínica" className="input-field" />
                            </TextoEmIdiomas>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            <div className="col-span-2">
                                <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Valor ({moeda})</label>
                                <div className="flex gap-1.5">
                                    <select value={form.tipoValor} onChange={e => setForm({ ...form, tipoValor: e.target.value as TipoValor })} className="input-field" style={{ maxWidth: 140 }}>
                                        <option value="fixo">Valor fixo</option>
                                        <option value="apartir">A partir de</option>
                                        <option value="faixa">De… até…</option>
                                        <option value="avaliacao">Só na avaliação</option>
                                    </select>
                                    {form.tipoValor !== 'avaliacao' && (
                                        <input type="number" min="0" value={form.valor} onChange={e => setForm({ ...form, valor: e.target.value })} placeholder={form.tipoValor === 'faixa' ? 'de' : '0'} className="input-field" />
                                    )}
                                    {form.tipoValor === 'faixa' && (
                                        <input type="number" min="0" value={form.valorAte} onChange={e => setForm({ ...form, valorAte: e.target.value })} placeholder="até" className="input-field" />
                                    )}
                                </div>
                            </div>
                            <div>
                                <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Desconto ({moeda})</label>
                                <input type="number" value={form.desconto} onChange={e => setForm({ ...form, desconto: e.target.value })} placeholder="0" className="input-field" />
                            </div>
                            <div>
                                <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Parcelas</label>
                                <input type="number" value={form.parcelas} onChange={e => setForm({ ...form, parcelas: e.target.value })} placeholder="1" className="input-field" />
                            </div>
                            <div>
                                <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Duração (min)</label>
                                <input type="number" value={form.duracao} onChange={e => setForm({ ...form, duracao: e.target.value })} placeholder="30" className="input-field" />
                            </div>
                        </div>
                        <div>
                            <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Descrição</label>
                            <TextoEmIdiomas {...emIdiomas('descricao')} linhas={2}>
                                <textarea value={form.descricao} onChange={e => setForm({ ...form, descricao: e.target.value })} rows={2} placeholder="Descreva o procedimento..." className="input-field" />
                            </TextoEmIdiomas>
                        </div>
                        <div>
                            <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Cuidados Pós-Procedimento</label>
                            <TextoEmIdiomas {...emIdiomas('posProcedimento')} linhas={2}>
                                <textarea value={form.posProcedimento} onChange={e => setForm({ ...form, posProcedimento: e.target.value })} rows={2} placeholder="Orientações pós-procedimento..." className="input-field" />
                            </TextoEmIdiomas>
                        </div>

                        {/* Fotos e vídeos que a IARA manda para a paciente. Sobem
                            na hora, então precisam do procedimento já criado. */}
                        {acabouDeCriar && (
                            <p className="text-xs p-3 rounded-lg" style={{ background: 'rgba(16,185,129,0.1)', color: '#059669' }}>
                                ✅ Procedimento criado. Se quiser, anexe abaixo fotos e vídeos de trabalhos para a IARA mostrar às pacientes.
                            </p>
                        )}
                        {editId ? (
                            <AnexosProcedimento key={editId} procedimentoId={editId} />
                        ) : (
                            <p className="text-xs p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
                                📎 Depois de criar, você pode anexar fotos, vídeos e PDFs que a IARA manda para as pacientes.
                            </p>
                        )}

                        {/* ===== MULTI-SELECT DE PROFISSIONAIS ===== */}
                        {comEquipe && profissionais.length > 0 && (
                            <div style={{ borderTop: '1px solid var(--border-default, var(--border-default))', paddingTop: 12 }}>
                                <label className="text-xs font-semibold mb-2 block" style={{ color: 'var(--text-primary)' }}>
                                    👩‍⚕️ Quem realiza este procedimento?
                                </label>
                                <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>
                                    Selecione os profissionais que realizam este procedimento
                                </p>
                                <div className="space-y-2">
                                    {profissionais.map(prof => {
                                        const selected = form.profissionalIds.includes(prof.id)
                                        return (
                                            <button
                                                key={prof.id}
                                                type="button"
                                                onClick={() => toggleProfInForm(prof.id)}
                                                className="w-full flex items-center gap-3 p-3 rounded-xl text-left transition-all"
                                                style={{
                                                    background: selected ? 'color-mix(in srgb, var(--destaque) 10%, transparent)' : 'var(--bg-secondary, var(--bg-subtle))',
                                                    border: `2px solid ${selected ? 'var(--destaque)' : 'var(--border-default, var(--border-default))'}`,
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                {/* Checkbox visual */}
                                                <div style={{
                                                    width: 22, height: 22, borderRadius: 6,
                                                    border: `2px solid ${selected ? 'var(--destaque)' : 'var(--border-hover)'}`,
                                                    background: selected ? 'linear-gradient(135deg, var(--destaque-fundo), var(--destaque-escuro))' : 'transparent',
                                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                    flexShrink: 0, transition: 'all 0.2s',
                                                }}>
                                                    {selected && <span style={{ color: '#fff', fontSize: 12, fontWeight: 700 }}>✓</span>}
                                                </div>
                                                <div className="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold text-white flex-shrink-0"
                                                    style={{ background: 'linear-gradient(135deg, var(--forte), var(--forte-claro))' }}>
                                                    {prof.nome.charAt(0).toUpperCase()}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <p className="font-medium text-sm" style={{ color: 'var(--text-primary)' }}>
                                                        {prof.tratamento && prof.tratamento !== 'nome' ? `${prof.tratamento} ` : ''}{prof.nome}
                                                    </p>
                                                    {prof.especialidade && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{prof.especialidade}</p>}
                                                </div>
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                    <div className="flex gap-2 mt-4">
                        <button onClick={handleSubmit} disabled={saving} className="btn-primary flex items-center gap-2 text-sm">
                            {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
                            {editId ? 'Salvar' : 'Criar'}
                        </button>
                        <button onClick={resetForm} className="btn-secondary flex items-center gap-2 text-sm">
                            <X size={16} /> Cancelar
                        </button>
                    </div>
                </div>
            )}

            {/* ========== LISTA DE PROCEDIMENTOS ========== */}
            {procs.length === 0 ? (
                <div className="text-center py-16" style={{ color: 'var(--text-muted)' }}>
                    <Stethoscope size={48} className="mx-auto mb-3" />
                    <p>Nenhum procedimento cadastrado</p>
                    <p className="text-sm mt-1">Adicione seus procedimentos para montar seu catálogo</p>
                </div>
            ) : (
                <div className="space-y-2">
                    {procs.map(p => (
                        <div
                            key={p.id}
                            className="glass-card overflow-hidden"
                        >
                            <div className="flex items-center justify-between p-4 cursor-pointer" onClick={() => setExpandedId(expandedId === p.id ? null : p.id)}>
                                <div className="flex items-center gap-3 flex-1 min-w-0">
                                    <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: 'color-mix(in srgb, var(--destaque) 10%, transparent)' }}>
                                        <Stethoscope size={18} className="text-destaque-texto" />
                                    </div>
                                    <div className="min-w-0">
                                        <h3 className="font-medium text-sm truncate" style={{ color: 'var(--text-primary)' }}>{p.nome}</h3>
                                        <div className="flex items-center gap-3 text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                            <span className="flex items-center gap-1">
                                                <DollarSign size={12} />
                                                {textoDoPreco(p, moeda)}
                                                {p.desconto > 0 && <span className="text-green-500 ml-1">(-{moeda} {p.desconto.toFixed(2)})</span>}
                                            </span>
                                            {p.duracao && (
                                                <span className="flex items-center gap-1">
                                                    <Clock size={12} /> {p.duracao}min
                                                </span>
                                            )}
                                        </div>
                                        {/* Badges de profissionais */}
                                        {p.profissionaisInfo && p.profissionaisInfo.length > 0 && (
                                            <div className="flex gap-1 mt-1.5 flex-wrap">
                                                {p.profissionaisInfo.map(prof => (
                                                    <span key={prof.id} className="text-xs px-2 py-0.5 rounded-full font-medium"
                                                        style={{ background: 'color-mix(in srgb, var(--forte) 8%, transparent)', color: 'var(--text-primary)' }}>
                                                        {prof.tratamento && prof.tratamento !== 'nome' ? `${prof.tratamento} ` : ''}{prof.nome}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <div className="flex items-center gap-1">
                                    <button onClick={(e) => { e.stopPropagation(); handleEdit(p) }} className="p-2 rounded-lg transition-colors" style={{ color: 'var(--text-muted)' }}>
                                        <Edit3 size={15} />
                                    </button>
                                    <button onClick={(e) => { e.stopPropagation(); handleDelete(p.id) }} className="p-2 rounded-lg transition-colors text-red-400 hover:text-red-500">
                                        <Trash2 size={15} />
                                    </button>
                                    {expandedId === p.id ? <ChevronUp size={16} style={{ color: 'var(--text-muted)' }} /> : <ChevronDown size={16} style={{ color: 'var(--text-muted)' }} />}
                                </div>
                            </div>

                            {expandedId === p.id && (
                                <div className="px-4 pb-4 pt-0 text-sm space-y-2" style={{ borderTop: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>
                                    {p.descricao && (
                                        <div className="pt-3">
                                            <span className="text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Descrição</span>
                                            <p className="mt-1">{p.descricao}</p>
                                        </div>
                                    )}
                                    {p.posProcedimento && (
                                        <div>
                                            <span className="text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Pós-Procedimento</span>
                                            <p className="mt-1">{p.posProcedimento}</p>
                                        </div>
                                    )}
                                    {p.parcelas && (
                                        <div>
                                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Até {p.parcelas}x no cartão</span>
                                        </div>
                                    )}
                                    {p.profissionaisInfo && p.profissionaisInfo.length > 0 && (
                                        <div>
                                            <span className="text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Profissionais</span>
                                            <div className="flex gap-2 mt-1 flex-wrap">
                                                {p.profissionaisInfo.map(prof => (
                                                    <span key={prof.id} className="text-xs px-2.5 py-1 rounded-lg font-medium"
                                                        style={{ background: 'color-mix(in srgb, var(--destaque) 10%, transparent)', color: 'var(--destaque-texto)', border: '1px solid color-mix(in srgb, var(--destaque) 20%, transparent)' }}>
                                                        👩‍⚕️ {prof.tratamento && prof.tratamento !== 'nome' ? `${prof.tratamento} ` : ''}{prof.nome}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}
