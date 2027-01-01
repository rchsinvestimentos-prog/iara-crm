'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import UpgradeOverlay from '@/components/UpgradeOverlay';
import { useT } from '@/components/IdiomaProvider';
import WhatsAppOficialConexao from '@/components/WhatsAppOficialConexao';
import { confirmar, irAoGoogle, prepararSaida, useVolta } from '@/lib/dentro';

interface Instancia {
    id: number;
    canal: string;
    nome_instancia: string;
    evolution_instance: string;
    numero_whatsapp: string;
    status_conexao: string;
    ig_username: string;
    nome_assistente: string;
    idioma: string;
    horario_inicio: string;
    horario_fim: string;
    atender_fds: boolean;
    ativo: boolean;
    _legado?: boolean;
}

interface Limites {
    max_instancias_whatsapp: number;
    max_instancias_instagram: number;
}

export default function ConexoesPage() {
    const { t } = useT();
    const [instancias, setInstancias] = useState<Instancia[]>([]);
    const [limites, setLimites] = useState<Limites>({ max_instancias_whatsapp: 1, max_instancias_instagram: 0 });
    const [plano, setPlano] = useState(1);
    // Vem da API: aberto para todos depois da aprovação da Meta, ou só para as
    // clínicas de teste antes disso.
    const [instagramLiberado, setInstagramLiberado] = useState(false);
    // Resultado da conexão do Instagram (o callback volta com ?ig_connected/?ig_error)
    const [igAviso, setIgAviso] = useState<{ ok: boolean; texto: string } | null>(null);
    const [loading, setLoading] = useState(true);
    const [calendarConnected, setCalendarConnected] = useState(false);
    const [calendarId, setCalendarId] = useState('');
    const [appleCalendarConnected, setAppleCalendarConnected] = useState(false);
    const [calendarProvider, setCalendarProvider] = useState('google');
    const [conectando, setConectando] = useState(false);

    // Diagnóstico real da agenda. O card dizia "Conectada" só porque existia
    // um token gravado — token existe e não funciona é o caso comum, porque o
    // do Google vale 1 hora e a falha de renovação não avisa ninguém.
    const [agenda, setAgenda] = useState<{ funcionando: boolean; problemas: string[] } | null>(null);

    useEffect(() => {
        fetch('/api/agenda/diagnostico')
            .then(r => r.json())
            .then(d => { if (!d.error) setAgenda(d) })
            .catch(() => { });
    }, []);

    // Apple Calendar modal
    const [appleModal, setAppleModal] = useState<{
        open: boolean;
        email: string;
        password: string;
        loading: boolean;
        error: string;
        success: boolean;
    }>({
        open: false,
        email: '',
        password: '',
        loading: false,
        error: '',
        success: false,
    });

    // QR Code modal
    const [qrModal, setQrModal] = useState<{
        open: boolean;
        instanceId: number | null;
        instanceName: string;
        qrcode: string;
        pairingCode: string;
        loading: boolean;
        error: string;
        elapsed: number;
    }>({
        open: false,
        instanceId: null,
        instanceName: '',
        qrcode: '',
        pairingCode: '',
        loading: false,
        error: '',
        elapsed: 0,
    });

    // Disconnect state
    const [desconectando, setDesconectando] = useState<number | null>(null);

    // Confirm modal for disconnect
    const [confirmModal, setConfirmModal] = useState<{
        open: boolean;
        instanceId: number | null;
        deleteCompletamente: boolean;
        message: string;
    }>({
        open: false,
        instanceId: null,
        deleteCompletamente: false,
        message: '',
    });

    // Polling ref
    const pollingRef = useRef<NodeJS.Timeout | null>(null);
    const elapsedRef = useRef<NodeJS.Timeout | null>(null);

    // ==================== Fetch Instâncias ====================

    const fetchInstancias = useCallback(async () => {
        try {
            const res = await fetch('/api/instancias');
            // Falhou: fica o que já estava na tela, em vez de parecer que desconectou
            if (!res.ok) throw new Error(`/api/instancias respondeu ${res.status}`);
            const data = await res.json();
            setInstancias(data.instancias || []);
            setLimites(data.limites || { max_instancias_whatsapp: 1, max_instancias_instagram: 0 });
            setPlano(data.plano || 1);
            setInstagramLiberado(!!data.instagramLiberado);
            setCalendarConnected(!!data.calendarConnected);
            setCalendarId(data.calendarId || '');
            setAppleCalendarConnected(!!data.appleCalendarConnected);
            setCalendarProvider(data.calendarProvider || 'google');
        } catch (e) { console.error(e); }
        setLoading(false);
    }, []);

    useEffect(() => { fetchInstancias(); }, [fetchInstancias]);
    useVolta(fetchInstancias); // voltou da aba do Google ou da Meta

    // Volta do login do Facebook: antes o resultado (inclusive o erro) não
    // aparecia em lugar nenhum e a clínica ficava sem saber o que houve.
    useEffect(() => {
        const p = new URLSearchParams(window.location.search);
        const ok = p.get('ig_connected');
        const erro = p.get('ig_error');
        if (!ok && !erro) return;
        if (ok) {
            const usuario = p.get('ig_username');
            setIgAviso({ ok: true, texto: usuario ? t('Instagram @{usuario} conectado! A IARA já responde as mensagens.', { usuario }) : t('Instagram conectado! A IARA já responde as mensagens.') });
        } else {
            const motivos: Record<string, string> = {
                cancelled: 'A conexão foi cancelada no Facebook.',
                missing_params: 'O Facebook não devolveu a autorização. Tente de novo.',
                invalid_state: 'O link de conexão venceu ou é de outra conta. Clique em Conectar de novo.',
                token_failed: 'O Facebook não confirmou a autorização. Tente de novo.',
                no_pages: 'Nenhuma página do Facebook foi encontrada. O Instagram precisa estar ligado a uma página.',
                no_ig_account: 'Nenhuma página tem um Instagram profissional ligado. Ligue o Instagram à página e tente de novo.',
                webhook_failed: 'O Instagram foi autorizado, mas a Meta não liberou o recebimento das mensagens. Tente de novo.',
                server_error: 'Erro ao concluir a conexão. Tente de novo.',
            };
            const detalhe = p.get('detail');
            setIgAviso({ ok: false, texto: t(motivos[erro!] || 'Erro ao concluir a conexão. Tente de novo.') + (detalhe ? ` (${detalhe})` : '') });
        }
        // O endereço fica com ?ig_...: limpar com history.replaceState fazia o
        // Next remontar a tela e o aviso sumia antes de aparecer.
    }, [t]);

    // Volta do login do Google Agenda: o resultado aparece no cartão da agenda.
    const [agendaAviso, setAgendaAviso] = useState<{ ok: boolean; texto: string } | null>(null);
    useEffect(() => {
        const p = new URLSearchParams(window.location.search);
        const erro = p.get('calendar_error');
        if (p.get('calendar_connected')) setAgendaAviso({ ok: true, texto: t('Google Agenda conectado!') });
        else if (erro) setAgendaAviso({
            ok: false,
            texto: t(erro === 'cancelled' ? 'A conexão foi cancelada no Google.'
                : erro === 'invalid_state' ? 'O link de conexão venceu ou é de outra conta. Clique em Conectar de novo.'
                    : 'O Google Agenda não foi conectado. Tente de novo.'),
        });
    }, [t]);

    // ==================== Verificar status real ao carregar ====================

    useEffect(() => {
        if (instancias.length === 0) return;
        
        // Para cada instância WhatsApp, verificar status real
        instancias.forEach(inst => {
            if (inst.canal === 'whatsapp' && inst.evolution_instance) {
                fetch(`/api/instancias/status?id=${inst.id}`)
                    .then(res => res.json())
                    .then(data => {
                        if (data.connected) {
                            // Atualizar no state local
                            setInstancias(prev => prev.map(i =>
                                i.id === inst.id
                                    ? { ...i, status_conexao: 'conectado', numero_whatsapp: data.number || i.numero_whatsapp }
                                    : i
                            ));
                        } else {
                            setInstancias(prev => prev.map(i =>
                                i.id === inst.id ? { ...i, status_conexao: 'desconectado' } : i
                            ));
                        }
                    })
                    .catch(() => { /* silencioso */ });
            }
        });
    }, [instancias.length]); // eslint-disable-line react-hooks/exhaustive-deps

    // ==================== Conectar WhatsApp ====================

    async function conectarWhatsApp() {
        setConectando(true);
        try {
            const res = await fetch('/api/instancias', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    canal: 'whatsapp',
                    nome_instancia: 'Recepção Clínica',
                    nome_assistente: 'IARA',
                    idioma: 'pt-BR'
                })
            });
            const data = await res.json();
            if (!res.ok) {
                alert(data.error || t('Erro ao conectar'));
                return;
            }
            await fetchInstancias();
        } catch (e) {
            console.error(e);
            alert(t('Erro ao criar conexão'));
        }
        setConectando(false);
    }

    async function conectarInstagram() {
        setConectando(true);
        try {
            const res = await fetch('/api/instancias', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    canal: 'instagram',
                    nome_instancia: 'Instagram',
                    nome_assistente: 'IARA',
                    idioma: 'pt-BR'
                })
            });
            const data = await res.json();
            if (!res.ok) {
                alert(data.error || t('Erro ao conectar'));
                return;
            }
            await fetchInstancias();
        } catch (e) {
            console.error(e);
            alert(t('Erro ao criar conexão'));
        }
        setConectando(false);
    }

    // ==================== QR Code Flow ====================

    async function abrirQR(instanceId: number) {
        setQrModal({
            open: true,
            instanceId,
            instanceName: '',
            qrcode: '',
            pairingCode: '',
            loading: true,
            error: '',
            elapsed: 0,
        });

        try {
            const res = await fetch('/api/instancias/qr', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ instanceId }),
            });

            const data = await res.json();

            if (data.connected) {
                // Já está conectado!
                setQrModal(prev => ({ ...prev, open: false, loading: false }));
                await fetchInstancias();
                return;
            }

            if (!res.ok || !data.qrcode) {
                setQrModal(prev => ({
                    ...prev,
                    loading: false,
                    error: data.error || 'Erro ao gerar QR Code. Tente novamente.',
                }));
                return;
            }

            setQrModal(prev => ({
                ...prev,
                loading: false,
                qrcode: data.qrcode,
                pairingCode: data.pairingCode || '',
                instanceName: data.instanceName || '',
            }));

            // Iniciar polling de status
            iniciarPolling(instanceId);
        } catch (e: any) {
            setQrModal(prev => ({
                ...prev,
                loading: false,
                error: t('Erro de rede: {erro}', { erro: e?.message || t('tente novamente') }),
            }));
        }
    }

    function iniciarPolling(instanceId: number) {
        pararPolling();

        // Polling a cada 3 segundos
        pollingRef.current = setInterval(async () => {
            try {
                const res = await fetch(`/api/instancias/status?id=${instanceId}`);
                const data = await res.json();

                if (data.connected) {
                    onConexaoDetectada(instanceId, data.number);
                }
            } catch { /* silencioso */ }
        }, 3000);

        // Timer de elapsed
        elapsedRef.current = setInterval(() => {
            setQrModal(prev => ({ ...prev, elapsed: prev.elapsed + 1 }));
        }, 1000);
    }

    function pararPolling() {
        if (pollingRef.current) {
            clearInterval(pollingRef.current);
            pollingRef.current = null;
        }
        if (elapsedRef.current) {
            clearInterval(elapsedRef.current);
            elapsedRef.current = null;
        }
    }

    function onConexaoDetectada(instanceId: number, number?: string) {
        pararPolling();

        // Atualizar instância no state
        setInstancias(prev => prev.map(i =>
            i.id === instanceId
                ? { ...i, status_conexao: 'conectado', numero_whatsapp: number || i.numero_whatsapp }
                : i
        ));

        // Fechar modal com sucesso
        setQrModal(prev => ({
            ...prev,
            open: false,
            qrcode: '',
        }));

        // Refresh completo para pegar dados atualizados
        fetchInstancias();
    }

    function fecharQR() {
        pararPolling();
        setQrModal({
            open: false,
            instanceId: null,
            instanceName: '',
            qrcode: '',
            pairingCode: '',
            loading: false,
            error: '',
            elapsed: 0,
        });
    }

    // Cleanup polling on unmount
    useEffect(() => {
        return () => pararPolling();
    }, []);

    // ==================== Desconectar ====================

    function pedirDesconectar(id: number, deleteCompletamente: boolean = false) {
        const msg = deleteCompletamente
            ? 'Deseja REMOVER este canal completamente? A IARA vai parar de atender e a instância será deletada.'
            : 'Deseja DESCONECTAR o WhatsApp? Você precisará escanear o QR Code novamente.';

        setConfirmModal({
            open: true,
            instanceId: id,
            deleteCompletamente,
            message: msg,
        });
    }

    async function executarDesconectar() {
        if (!confirmModal.instanceId) return;

        const { instanceId, deleteCompletamente } = confirmModal;
        setConfirmModal(prev => ({ ...prev, open: false }));
        setDesconectando(instanceId);

        try {
            const res = await fetch('/api/instancias/disconnect', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    instanceId,
                    deleteInstance: deleteCompletamente,
                }),
            });

            const data = await res.json();

            if (!res.ok) {
                alert(data.error || t('Erro ao desconectar'));
            } else {
                await fetchInstancias();
            }
        } catch (e) {
            console.error(e);
            alert(t('Erro ao desconectar'));
        }

        setDesconectando(null);
    }

    // ==================== Helpers ====================

    const whatsapps = instancias.filter(i => i.canal === 'whatsapp');
    const instagrams = instancias.filter(i => i.canal === 'instagram');
    const whatsappsConectados = whatsapps.filter(i => i.status_conexao === 'conectado');
    const temWhatsApp = whatsapps.length > 0;
    const temInstagram = instagrams.length > 0;
    const podeAddWhatsApp = whatsapps.length < limites.max_instancias_whatsapp;
    const podeAddInstagram = instagrams.length < limites.max_instancias_instagram;

    const getStatusInfo = (status: string) => {
        switch (status) {
            case 'conectado': return { icon: '🟢', label: 'Conectado', color: 'var(--aviso-verde)' };
            case 'qr_pendente': return { icon: '🟡', label: 'Aguardando QR Code', color: 'var(--aviso-amarelo)' };
            default: return { icon: '🔴', label: 'Desconectado', color: '#dc2626' };
        }
    };

    const getNomeAmigavel = (inst: Instancia) => {
        if (inst.canal === 'instagram' && inst.ig_username) return `@${inst.ig_username}`;
        if (inst.numero_whatsapp && inst.numero_whatsapp.length > 5) {
            const num = inst.numero_whatsapp.replace(/\D/g, '');
            if (num.length >= 10) {
                const ddd = num.slice(-10, -8);
                const parte1 = num.slice(-8, -4);
                const parte2 = num.slice(-4);
                return `(${ddd}) ${parte1}-${parte2}`;
            }
            return inst.numero_whatsapp;
        }
        return inst.nome_instancia || 'WhatsApp';
    };

    if (loading) {
        return (
            <div style={{ maxWidth: 700, margin: '0 auto', padding: '60px 16px', textAlign: 'center' }}>
                <div style={{ fontSize: 32, marginBottom: 12 }}>⏳</div>
                <p style={{ color: 'var(--text-secondary)', fontSize: 15 }}>{t('Verificando suas conexões...')}</p>
            </div>
        );
    }

    return (
        <div style={{ maxWidth: 700, margin: '0 auto', padding: '24px 16px' }}>
            {/* Header */}
            <div style={{ marginBottom: 32 }}>
                <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                    {t('Conexões')}
                </h1>
                <p style={{ margin: '6px 0 0', color: 'var(--text-secondary)', fontSize: 14 }}>
                    {t('Conecte seus canais para a IARA começar a atender')}
                </p>
            </div>

            {/* ==================== WhatsApp ==================== */}
            <div style={{
                background: 'var(--bg-secondary)', borderRadius: 20, padding: '24px 28px',
                border: '1px solid var(--border-default)', marginBottom: 16,
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: temWhatsApp ? 20 : 0 }}>
                    <div style={{
                        width: 44, height: 44, borderRadius: 12,
                        background: 'linear-gradient(135deg, #25D366, #128C7E)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 22, flexShrink: 0
                    }}>💬</div>
                    <div style={{ flex: 1 }}>
                        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>WhatsApp</h2>
                        <p style={{ margin: '2px 0 0', fontSize: 14, color: 'var(--text-muted)' }}>
                            {whatsappsConectados.length > 0
                                ? t(whatsappsConectados.length > 1 ? '{n} números conectados' : '{n} número conectado', { n: whatsappsConectados.length })
                                : temWhatsApp ? t('Nenhum número conectado') : t('Conecte seu número para a IARA atender')
                            }
                        </p>
                    </div>
                    {!temWhatsApp && podeAddWhatsApp && (
                        <button
                            onClick={conectarWhatsApp}
                            disabled={conectando}
                            style={{
                                background: 'linear-gradient(135deg, #25D366, #128C7E)',
                                color: '#fff', border: 'none', borderRadius: 12,
                                padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                opacity: conectando ? 0.6 : 1, whiteSpace: 'nowrap'
                            }}
                        >
                            {conectando ? `⏳ ${t('Conectando...')}` : `+ ${t('Conectar')}`}
                        </button>
                    )}
                </div>

                {/* Cards WhatsApp conectados */}
                {whatsapps.map(inst => {
                    const status = getStatusInfo(inst.status_conexao);
                    const isDesconectando = desconectando === inst.id;

                    return (
                        <div key={inst.id} style={{
                            display: 'flex', alignItems: 'center', gap: 14,
                            padding: '14px 18px', borderRadius: 14,
                            background: inst.status_conexao === 'conectado' ? 'rgba(37,211,102,0.06)' : 'rgba(239,68,68,0.04)',
                            border: `1px solid ${inst.status_conexao === 'conectado' ? 'rgba(37,211,102,0.15)' : 'rgba(239,68,68,0.1)'}`,
                            marginBottom: 10
                        }}>
                            <div style={{ flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <span style={{ fontSize: 14 }}>{status.icon}</span>
                                    <span style={{ fontWeight: 600, fontSize: 15, color: 'var(--text-primary)' }}>
                                        {inst.status_conexao === 'conectado' ? getNomeAmigavel(inst) : inst.nome_instancia}
                                    </span>
                                </div>
                                <div style={{ fontSize: 14, color: status.color, fontWeight: 500, marginTop: 3, marginLeft: 22 }}>
                                    {t(status.label)}
                                    {inst.status_conexao === 'conectado' && inst.numero_whatsapp && (
                                        <span style={{ color: 'var(--text-muted)', fontWeight: 400, marginLeft: 8 }}>
                                            {inst.numero_whatsapp}
                                        </span>
                                    )}
                                </div>
                            </div>
                            <div style={{ display: 'flex', gap: 8 }}>
                                {inst.status_conexao !== 'conectado' && (
                                    <button
                                        onClick={() => abrirQR(inst.id)}
                                        style={{
                                            background: '#25D366', color: '#fff', border: 'none',
                                            borderRadius: 10, padding: '8px 16px', cursor: 'pointer',
                                            fontWeight: 600, fontSize: 13
                                        }}
                                    >📱 {t('Escanear QR')}</button>
                                )}
                                {inst.status_conexao === 'conectado' && (
                                    <button
                                        onClick={() => pedirDesconectar(inst.id, false)}
                                        disabled={isDesconectando}
                                        style={{
                                            background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)',
                                            borderRadius: 10, padding: '8px 14px', cursor: 'pointer',
                                            fontSize: 14, color: 'var(--aviso-vermelho)', fontWeight: 500,
                                            opacity: isDesconectando ? 0.5 : 1,
                                        }}
                                        title={t('Desconectar WhatsApp')}
                                    >
                                        {isDesconectando ? '⏳' : `🔌 ${t('Desconectar')}`}
                                    </button>
                                )}
                                <button
                                    onClick={() => pedirDesconectar(inst.id, false)}
                                    disabled={isDesconectando}
                                    style={{
                                        background: 'none', border: '1px solid rgba(220,50,50,0.15)',
                                        borderRadius: 10, padding: '8px 14px', cursor: 'pointer',
                                        fontSize: 14, color: 'var(--text-muted)',
                                        opacity: isDesconectando ? 0.5 : 1,
                                    }}
                                    title={t('Desconectar canal')}
                                >🔌</button>
                            </div>
                        </div>
                    );
                })}

                {/* Botão adicionar mais WhatsApp */}
                {temWhatsApp && podeAddWhatsApp && (
                    <button
                        onClick={conectarWhatsApp}
                        disabled={conectando}
                        style={{
                            width: '100%', padding: '12px', borderRadius: 12,
                            border: '2px dashed rgba(37,211,102,0.3)', background: 'none',
                            color: '#25D366', fontWeight: 600, fontSize: 14,
                            cursor: 'pointer', marginTop: 4
                        }}
                    >+ {t('Adicionar outro número')}</button>
                )}
            </div>

            {/* ============ WhatsApp Oficial ============ */}
            {/* Liberado (app da Meta aprovado ou clínica de teste): card de conexão.
                Senão, o anúncio "Em breve" abaixo, sem prometer data. */}
            <WhatsAppOficialConexao emBreve={
                <div style={{
                    background: 'var(--bg-secondary)', borderRadius: 20, padding: '24px 28px',
                    border: '1px dashed var(--border-hover)', marginBottom: 16,
                    boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div style={{
                            width: 44, height: 44, borderRadius: 12,
                            background: 'linear-gradient(135deg, #128C7E, #075E54)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontSize: 22, flexShrink: 0, opacity: 0.75
                        }}>✅</div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' as const }}>
                                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>
                                    {t('WhatsApp Oficial')}
                                </h2>
                                <span style={{
                                    background: 'var(--bg-subtle)', color: 'var(--text-secondary)',
                                    fontSize: 14, fontWeight: 700, letterSpacing: '0.06em',
                                    padding: '3px 9px', borderRadius: 999, textTransform: 'uppercase' as const,
                                    whiteSpace: 'nowrap' as const
                                }}>{t('Em breve')}</span>
                            </div>
                            <p style={{ margin: '2px 0 0', fontSize: 14, color: 'var(--text-muted)' }}>
                                {t('Conexão direta com a Meta, com selo de empresa verificada')}
                            </p>
                        </div>
                    </div>

                    <div style={{
                        marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--border-default)',
                        display: 'grid', gap: 10
                    }}>
                        {[
                            ['🛡️', 'Sem risco de bloqueio do número'],
                            ['✅', 'Selo verde de empresa verificada no seu perfil'],
                            ['📣', 'Envio de campanhas liberado pela própria Meta'],
                        ].map(([icone, texto]) => (
                            <div key={texto} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                <span style={{ fontSize: 15, flexShrink: 0 }}>{icone}</span>
                                <span style={{ fontSize: 14, color: 'var(--text-secondary)' }}>{t(texto)}</span>
                            </div>
                        ))}
                    </div>

                    <p style={{
                        margin: '16px 0 0', fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.5
                    }}>
                        {t(whatsappsConectados.length
                            ? 'Estamos em processo de aprovação junto à Meta. Você não precisa fazer nada agora — sua conexão atual continua funcionando normalmente, e avisaremos assim que puder migrar.'
                            : 'Estamos em processo de aprovação junto à Meta. Avisaremos assim que abrir. Para a IARA atender agora, conecte o seu número no WhatsApp aqui em cima.')}
                    </p>
                </div>
            } />

            {/* ==================== Instagram ==================== */}
            <UpgradeOverlay
                planoAtual={plano}
                planoMinimo={2}
                nomeFeature={t('Mensagens do Instagram com IA')}
                descricao={t('A IARA responde as mensagens do Instagram automaticamente, 24/7. Faça upgrade para o plano Pro!')}
                beneficios={[
                    t('Respostas automáticas nas mensagens do Instagram'),
                    t('Atendimento 24/7 também pelo Instagram'),
                    t('A IARA agenda consultas pelas mensagens'),
                    t('Até 3 profissionais na equipe'),
                    t('12 vozes ultra realistas'),
                ]}
            >
            <div style={{
                background: 'var(--bg-secondary)', borderRadius: 20, padding: '24px 28px',
                border: '1px solid var(--border-default)', marginBottom: 16,
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: temInstagram ? 20 : 0 }}>
                    <div style={{
                        width: 44, height: 44, borderRadius: 12,
                        background: 'linear-gradient(135deg, #E1306C, #833AB4, #405DE6)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 22, flexShrink: 0
                    }}>📷</div>
                    <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>Instagram</h2>
                            {!instagramLiberado && (
                                <span style={{
                                    background: 'var(--bg-subtle)', color: 'var(--text-secondary)',
                                    fontSize: 14, fontWeight: 700, letterSpacing: '0.06em',
                                    padding: '3px 9px', borderRadius: 999,
                                    textTransform: 'uppercase' as const, whiteSpace: 'nowrap' as const
                                }}>{t('Em breve')}</span>
                            )}
                        </div>
                        <p style={{ margin: '2px 0 0', fontSize: 14, color: 'var(--text-muted)' }}>
                            {!instagramLiberado
                                ? t('A IARA vai responder as mensagens automaticamente')
                                : temInstagram
                                    ? t(instagrams.length > 1 ? '{n} contas conectadas' : '{n} conta conectada', { n: instagrams.length })
                                    : t('Conecte para a IARA responder as mensagens')
                            }
                        </p>
                    </div>
                    {instagramLiberado && !temInstagram && podeAddInstagram && (
                        <button
                            onClick={conectarInstagram}
                            disabled={conectando}
                            style={{
                                background: 'linear-gradient(135deg, #E1306C, #833AB4)',
                                color: '#fff', border: 'none', borderRadius: 12,
                                padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                opacity: conectando ? 0.6 : 1, whiteSpace: 'nowrap' as const
                            }}
                        >
                            {conectando ? `⏳ ${t('Conectando...')}` : `+ ${t('Conectar')}`}
                        </button>
                    )}
                </div>

                {igAviso && (
                    <div style={{
                        margin: '0 0 12px', padding: '10px 14px', borderRadius: 12, fontSize: 14,
                        background: igAviso.ok ? '#f0fdf4' : '#fef2f2',
                        border: `1px solid ${igAviso.ok ? '#bbf7d0' : '#fecaca'}`,
                        color: igAviso.ok ? '#166534' : '#b91c1c'
                    }}>{igAviso.texto}</div>
                )}

                {/* Cards Instagram conectados */}
                {instagrams.map(inst => {
                    const status = getStatusInfo(inst.status_conexao);
                    return (
                        <div key={inst.id} style={{
                            display: 'flex', alignItems: 'center', gap: 14,
                            padding: '14px 18px', borderRadius: 14,
                            background: 'rgba(225,48,108,0.04)',
                            border: '1px solid rgba(225,48,108,0.1)',
                            marginBottom: 10
                        }}>
                            <div style={{ flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <span style={{ fontSize: 14 }}>{status.icon}</span>
                                    <span style={{ fontWeight: 600, fontSize: 15, color: 'var(--text-primary)' }}>{getNomeAmigavel(inst)}</span>
                                </div>
                                <div style={{ fontSize: 14, color: status.color, fontWeight: 500, marginTop: 3, marginLeft: 22 }}>
                                    {t(status.label)}
                                </div>
                            </div>
                            {instagramLiberado && inst.status_conexao !== 'conectado' && (
                                <button
                                    onClick={async () => {
                                        const saida = prepararSaida(url => window.open(url, '_blank'));
                                        try {
                                            const res = await fetch('/api/instagram/auth');
                                            const data = await res.json();
                                            if (data.authUrl) {
                                                saida.ir(data.authUrl);
                                            } else {
                                                saida.cancelar();
                                                alert(data.error || t('Erro ao iniciar conexão com Instagram'));
                                            }
                                        } catch (e) {
                                            console.error(e);
                                            saida.cancelar();
                                            alert(t('Erro ao conectar Instagram'));
                                        }
                                    }}
                                    style={{
                                        background: 'linear-gradient(135deg, #E1306C, #833AB4)',
                                        color: '#fff', border: 'none', borderRadius: 12,
                                        padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                        whiteSpace: 'nowrap' as const
                                    }}
                                >📲 {t('Conectar')}</button>
                            )}
                            <button
                                onClick={() => pedirDesconectar(inst.id, false)}
                                style={{
                                    background: 'none', border: '1px solid rgba(220,50,50,0.15)',
                                    borderRadius: 10, padding: '8px 14px', cursor: 'pointer',
                                    fontSize: 14, color: 'var(--text-muted)'
                                }}
                                title={t('Desconectar canal')}
                            >🔌</button>
                        </div>
                    );
                })}
            </div>
            </UpgradeOverlay>

            {/* ==================== Google Calendar ==================== */}
            <div style={{
                background: 'var(--bg-secondary)', borderRadius: 20, padding: '24px 28px',
                border: '1px solid var(--border-default)', marginBottom: 16,
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
            }}>
                {agendaAviso && (
                    <div role="status" style={{
                        margin: '0 0 14px', padding: '10px 14px', borderRadius: 12, fontSize: 14,
                        background: agendaAviso.ok ? '#f0fdf4' : '#fef2f2',
                        border: `1px solid ${agendaAviso.ok ? '#bbf7d0' : '#fecaca'}`,
                        color: agendaAviso.ok ? '#166534' : '#b91c1c'
                    }}>{agendaAviso.texto}</div>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{
                        width: 44, height: 44, borderRadius: 12,
                        background: calendarConnected
                            ? 'linear-gradient(135deg, #4285F4, #34A853)'
                            : 'linear-gradient(135deg, var(--neutro), var(--neutro))',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 22, flexShrink: 0
                    }}>🗓️</div>
                    <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Google Agenda')}</h2>
                            {calendarConnected && <span style={{ fontSize: 14 }}>{agenda?.funcionando === false ? '🟠' : '🟢'}</span>}
                        </div>
                        <p style={{ margin: '2px 0 0', fontSize: 14, color: agenda && !agenda.funcionando && calendarConnected ? '#b45309' : 'var(--text-muted)' }}>
                            {!calendarConnected
                                ? t('Conecte para a IARA agendar consultas na sua agenda')
                                : agenda === null
                                    ? t('Verificando a conexão...')
                                    : agenda.funcionando
                                        ? t('Funcionando — IARA agenda e verifica horários automaticamente')
                                        : agenda.problemas[0] || t('A agenda não está sincronizando.')
                            }
                        </p>
                        {agenda && !agenda.funcionando && agenda.problemas.length > 1 && (
                            <ul style={{ margin: '6px 0 0 16px', padding: 0, fontSize: 14, color: '#b45309' }}>
                                {agenda.problemas.slice(1).map(p => <li key={p}>{p}</li>)}
                            </ul>
                        )}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                        <button
                            onClick={() => irAoGoogle('/api/auth/google-calendar', url => window.open(url, '_self'))}
                            style={{
                                background: calendarConnected
                                    ? 'rgba(0,0,0,0.05)'
                                    : 'linear-gradient(135deg, #4285F4, #34A853)',
                                color: calendarConnected ? 'var(--text-secondary)' : '#fff',
                                border: 'none', borderRadius: 12,
                                padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                whiteSpace: 'nowrap'
                            }}
                        >
                            {calendarConnected ? `🔄 ${t('Reconectar')}` : `+ ${t('Conectar')}`}
                        </button>
                        {/* Só o Apple Calendar tinha como desconectar. No Google, quem
                            quisesse parar de sincronizar precisava revogar o acesso
                            pelo painel da conta, longe daqui. */}
                        {calendarConnected && (
                            <button
                                onClick={async () => {
                                    if (!(await confirmar(t('Desconectar o Google Agenda? A IARA para de criar e consultar eventos nele. Os agendamentos já feitos continuam no seu Google.')))) return
                                    setConectando(true)
                                    try {
                                        const r = await fetch('/api/auth/google-calendar/disconnect', {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({}),
                                        })
                                        if (r.ok) window.location.reload()
                                        else alert(t('Não consegui desconectar. Tente de novo.'))
                                    } catch {
                                        alert(t('Não consegui desconectar. Tente de novo.'))
                                    } finally {
                                        setConectando(false)
                                    }
                                }}
                                disabled={conectando}
                                style={{
                                    background: 'none', color: 'var(--text-muted)',
                                    border: '1px solid var(--border-default)', borderRadius: 12,
                                    padding: '10px 16px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                    whiteSpace: 'nowrap', opacity: conectando ? 0.6 : 1,
                                }}
                            >
                                {t('Desconectar')}
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* ==================== Apple Calendar ==================== */}
            <div style={{
                background: 'var(--bg-secondary)', borderRadius: 20, padding: '24px 28px',
                border: '1px solid var(--border-default)', marginBottom: 16,
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{
                        width: 44, height: 44, borderRadius: 12,
                        background: appleCalendarConnected
                            ? 'linear-gradient(135deg, #FF3B30, #FF9500)'
                            : 'linear-gradient(135deg, var(--neutro), var(--neutro))',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 22, flexShrink: 0
                    }}>🍎</div>
                    <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>Apple Calendar</h2>
                            {appleCalendarConnected && <span style={{ fontSize: 14 }}>🟢</span>}
                        </div>
                        <p style={{ margin: '2px 0 0', fontSize: 14, color: 'var(--text-muted)' }}>
                            {appleCalendarConnected
                                ? t('Conectada — IARA agenda no Apple Calendar automaticamente')
                                : t('Alternativa ao Google Agenda para quem usa iPhone/Mac')
                            }
                        </p>
                    </div>
                    {appleCalendarConnected ? (
                        <button
                            onClick={async () => {
                                if (!(await confirmar(t('Desconectar Apple Calendar?')))) return;
                                try {
                                    await fetch('/api/auth/apple-calendar/disconnect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
                                    setAppleCalendarConnected(false);
                                    setCalendarProvider('google');
                                } catch { alert(t('Erro ao desconectar')); }
                            }}
                            style={{
                                background: 'rgba(239,68,68,0.08)', color: 'var(--aviso-vermelho)',
                                border: '1px solid rgba(239,68,68,0.2)', borderRadius: 12,
                                padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                whiteSpace: 'nowrap' as const
                            }}
                        >🔌 {t('Desconectar')}</button>
                    ) : (
                        <button
                            onClick={() => setAppleModal(prev => ({ ...prev, open: true, error: '', success: false }))}
                            style={{
                                background: 'linear-gradient(135deg, #FF3B30, #FF9500)',
                                color: '#fff', border: 'none', borderRadius: 12,
                                padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                whiteSpace: 'nowrap' as const
                            }}
                        >+ {t('Conectar')}</button>
                    )}
                </div>
            </div>

            {/* ==================== Contatos Google ==================== */}
            <div style={{
                background: 'var(--bg-secondary)', borderRadius: 20, padding: '24px 28px',
                border: '1px solid var(--border-default)', marginBottom: 16,
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{
                        width: 44, height: 44, borderRadius: 12,
                        background: 'linear-gradient(135deg, #4285F4, #EA4335)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 22, flexShrink: 0
                    }}>👥</div>
                    <div style={{ flex: 1 }}>
                        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>{t('Google Contatos')}</h2>
                        <p style={{ margin: '2px 0 0', fontSize: 14, color: 'var(--text-muted)' }}>
                            {t('Importe contatos do Google para o CRM')}
                        </p>
                    </div>
                    <a
                        href="/contatos"
                        style={{
                            background: 'rgba(0,0,0,0.05)',
                            color: 'var(--text-secondary)', border: 'none', borderRadius: 12,
                            padding: '10px 20px', fontWeight: 600, fontSize: 14,
                            textDecoration: 'none', whiteSpace: 'nowrap'
                        }}
                    >📂 {t('Importar')}</a>
                </div>
            </div>

            {/* ==================== Dica de Ajuda ==================== */}
            <div style={{
                background: 'color-mix(in srgb, var(--forte) 4%, transparent)', borderRadius: 16, padding: '18px 22px',
                border: '1px solid color-mix(in srgb, var(--forte) 10%, transparent)', marginTop: 8
            }}>
                <p style={{ margin: 0, fontSize: 14, color: 'var(--text-primary)', fontWeight: 600, marginBottom: 6 }}>
                    💡 {t('Dica')}
                </p>
                <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    {t('Para conectar o WhatsApp, basta escanear o QR Code com seu celular — como no WhatsApp Web. A IARA vai começar a atender automaticamente assim que conectar!')}
                </p>
            </div>

            {/* ==================== Apple Calendar Modal ==================== */}
            {appleModal.open && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(0,0,0,0.5)', display: 'flex',
                    alignItems: 'center', justifyContent: 'center',
                    zIndex: 9999, backdropFilter: 'blur(4px)',
                }}
                    onClick={(e) => { if (e.target === e.currentTarget) setAppleModal(prev => ({ ...prev, open: false })); }}
                >
                    <div style={{
                        background: 'var(--bg-secondary)', borderRadius: 24, padding: '32px',
                        maxWidth: 480, width: '90vw',
                        boxShadow: '0 25px 50px rgba(0,0,0,0.2)',
                        border: '2px solid rgba(255,59,48,0.2)',
                    }}>
                        {/* Header */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
                            <span style={{ fontSize: 28 }}>🍎</span>
                            <h3 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: 'var(--text-primary)' }}>
                                {t('Conectar Apple Calendar')}
                            </h3>
                        </div>

                        {/* Guia passo-a-passo */}
                        <div style={{
                            background: 'rgba(255,149,0,0.06)', borderRadius: 14, padding: '14px 18px',
                            marginBottom: 20, border: '1px solid rgba(255,149,0,0.15)',
                        }}>
                            <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--aviso-amarelo)', marginBottom: 8 }}>
                                📋 {t('Como gerar a Senha de App:')}
                            </p>
                            <ol style={{ margin: 0, paddingLeft: 18, fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.8 }}>
                                <li>{t('Acesse')} <a href="https://appleid.apple.com/account/manage" target="_blank" rel="noopener" style={{ color: '#0066CC', fontWeight: 600 }}>appleid.apple.com</a></li>
                                <li>{t('Faça login com seu Apple ID')}</li>
                                <li>{t('Vá em')} <strong>{t('Segurança')}</strong> → <strong>{t('Senhas de App')}</strong></li>
                                <li>{t('Clique em')} <strong>{t('Gerar senha de app')}</strong></li>
                                <li>{t('Dê o nome')} <strong>"IARA"</strong> {t('e clique em')} <strong>{t('Criar')}</strong></li>
                                <li>{t('Copie a senha gerada e cole abaixo')}</li>
                            </ol>
                        </div>

                        {appleModal.success ? (
                            <div style={{
                                textAlign: 'center', padding: '24px 0',
                            }}>
                                <div style={{ fontSize: 48, marginBottom: 12 }}>✅</div>
                                <p style={{ fontSize: 16, fontWeight: 600, color: 'var(--aviso-verde)', margin: '0 0 8px' }}>
                                    {t('Apple Calendar conectado!')}
                                </p>
                                <p style={{ fontSize: 14, color: 'var(--text-secondary)', margin: 0 }}>
                                    {t('A IARA agora vai sincronizar agendamentos com o seu Apple Calendar.')}
                                </p>
                                <button
                                    onClick={() => { setAppleModal(prev => ({ ...prev, open: false })); fetchInstancias(); }}
                                    style={{
                                        marginTop: 20, background: 'linear-gradient(135deg, #FF3B30, #FF9500)',
                                        color: '#fff', border: 'none', borderRadius: 12,
                                        padding: '10px 24px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                    }}
                                >{t('Fechar')}</button>
                            </div>
                        ) : (
                            <>
                                {/* Form */}
                                <div style={{ marginBottom: 14 }}>
                                    <label style={{ display: 'block', fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>
                                        {t('Apple ID (email)')}
                                    </label>
                                    <input
                                        type="email"
                                        placeholder={t('seu@icloud.com')}
                                        value={appleModal.email}
                                        onChange={(e) => setAppleModal(prev => ({ ...prev, email: e.target.value, error: '' }))}
                                        style={{
                                            width: '100%', padding: '10px 14px', borderRadius: 10,
                                            border: '1px solid var(--border-default)', fontSize: 14,
                                            outline: 'none', boxSizing: 'border-box',
                                        }}
                                    />
                                </div>
                                <div style={{ marginBottom: 20 }}>
                                    <label style={{ display: 'block', fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>
                                        {t('Senha de App (gerada acima)')}
                                    </label>
                                    <input
                                        type="password"
                                        placeholder="xxxx-xxxx-xxxx-xxxx"
                                        value={appleModal.password}
                                        onChange={(e) => setAppleModal(prev => ({ ...prev, password: e.target.value, error: '' }))}
                                        style={{
                                            width: '100%', padding: '10px 14px', borderRadius: 10,
                                            border: '1px solid var(--border-default)', fontSize: 14,
                                            outline: 'none', boxSizing: 'border-box',
                                        }}
                                    />
                                </div>

                                {appleModal.error && (
                                    <div style={{
                                        padding: '10px 14px', background: 'rgba(239,68,68,0.06)',
                                        borderRadius: 10, marginBottom: 16,
                                        border: '1px solid rgba(239,68,68,0.15)',
                                    }}>
                                        <p style={{ margin: 0, fontSize: 14, color: 'var(--aviso-vermelho)', fontWeight: 500 }}>
                                            ❌ {t(appleModal.error)}
                                        </p>
                                    </div>
                                )}

                                {/* Buttons */}
                                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                                    <button
                                        onClick={() => setAppleModal(prev => ({ ...prev, open: false }))}
                                        style={{
                                            background: 'rgba(0,0,0,0.05)', color: 'var(--text-secondary)',
                                            border: 'none', borderRadius: 12,
                                            padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                        }}
                                    >{t('Cancelar')}</button>
                                    <button
                                        onClick={async () => {
                                            if (!appleModal.email || !appleModal.password) {
                                                setAppleModal(prev => ({ ...prev, error: 'Preencha todos os campos.' }));
                                                return;
                                            }
                                            setAppleModal(prev => ({ ...prev, loading: true, error: '' }));
                                            try {
                                                const res = await fetch('/api/auth/apple-calendar', {
                                                    method: 'POST',
                                                    headers: { 'Content-Type': 'application/json' },
                                                    body: JSON.stringify({
                                                        email: appleModal.email,
                                                        appPassword: appleModal.password,
                                                    }),
                                                });
                                                const data = await res.json();
                                                if (!res.ok) {
                                                    setAppleModal(prev => ({ ...prev, loading: false, error: data.error || 'Erro ao conectar.' }));
                                                } else {
                                                    setAppleModal(prev => ({ ...prev, loading: false, success: true }));
                                                    setAppleCalendarConnected(true);
                                                    setCalendarProvider('apple');
                                                }
                                            } catch {
                                                setAppleModal(prev => ({ ...prev, loading: false, error: 'Erro de conexão. Tente novamente.' }));
                                            }
                                        }}
                                        disabled={appleModal.loading}
                                        style={{
                                            background: appleModal.loading ? 'var(--text-muted)' : 'linear-gradient(135deg, #FF3B30, #FF9500)',
                                            color: '#fff', border: 'none', borderRadius: 12,
                                            padding: '10px 24px', cursor: appleModal.loading ? 'not-allowed' : 'pointer',
                                            fontWeight: 600, fontSize: 14,
                                        }}
                                    >
                                        {appleModal.loading ? `⏳ ${t('Verificando...')}` : `🔗 ${t('Conectar')}`}
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* ==================== QR Code Modal ==================== */}
            {qrModal.open && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(0,0,0,0.5)', display: 'flex',
                    alignItems: 'center', justifyContent: 'center',
                    zIndex: 9999, backdropFilter: 'blur(4px)',
                }}
                    onClick={(e) => { if (e.target === e.currentTarget) fecharQR(); }}
                >
                    <div style={{
                        background: 'var(--bg-secondary)', borderRadius: 24, padding: '32px',
                        maxWidth: 440, width: '90vw',
                        boxShadow: '0 25px 50px rgba(0,0,0,0.2)',
                        textAlign: 'center',
                        border: '2px solid rgba(37,211,102,0.2)',
                    }}>
                        {/* Header */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 20 }}>
                            <span style={{ fontSize: 28 }}>📱</span>
                            <h3 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: 'var(--text-primary)' }}>
                                {t('Escaneie o QR Code')}
                            </h3>
                        </div>

                        <p style={{ color: 'var(--text-secondary)', fontSize: 14, margin: '0 0 20px', lineHeight: 1.5 }}>
                            {t('Abra o WhatsApp no celular → Menu (⋮) → Aparelhos conectados → Conectar')}
                        </p>

                        {/* QR Code display */}
                        {qrModal.loading && (
                            <div style={{ padding: '40px 0' }}>
                                <div style={{
                                    width: 40, height: 40, border: '3px solid var(--border-default)',
                                    borderTop: '3px solid #25D366', borderRadius: '50%',
                                    animation: 'spin 1s linear infinite',
                                    margin: '0 auto 12px',
                                }} />
                                <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>{t('Gerando QR Code...')}</p>
                                <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
                            </div>
                        )}

                        {qrModal.error && (
                            <div style={{
                                padding: '24px', background: 'rgba(239,68,68,0.06)',
                                borderRadius: 16, marginBottom: 16,
                                border: '1px solid rgba(239,68,68,0.15)',
                            }}>
                                <p style={{ color: 'var(--aviso-vermelho)', fontSize: 14, margin: 0, fontWeight: 500 }}>
                                    ❌ {t(qrModal.error)}
                                </p>
                            </div>
                        )}

                        {qrModal.qrcode && (
                            <div style={{
                                display: 'inline-block',
                                padding: 16,
                                background: 'var(--bg-secondary)',
                                borderRadius: 16,
                                border: '2px solid rgba(37,211,102,0.2)',
                                marginBottom: 16,
                            }}>
                                <img
                                    src={qrModal.qrcode.startsWith('data:') ? qrModal.qrcode : `data:image/png;base64,${qrModal.qrcode}`}
                                    alt={t('QR Code WhatsApp')}
                                    style={{ width: 280, height: 280, display: 'block' }}
                                />
                            </div>
                        )}

                        {/* Pairing Code */}
                        {qrModal.pairingCode && (
                            <div style={{
                                background: 'rgba(37,211,102,0.06)',
                                borderRadius: 12, padding: '10px 16px',
                                marginBottom: 16,
                                border: '1px solid rgba(37,211,102,0.15)',
                            }}>
                                <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>{t('Código de pareamento:')}</p>
                                <p style={{ margin: '4px 0 0', fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: 4 }}>
                                    {qrModal.pairingCode}
                                </p>
                            </div>
                        )}

                        {/* Status do polling */}
                        {qrModal.qrcode && !qrModal.error && (
                            <div style={{
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                gap: 8, marginBottom: 16,
                            }}>
                                <div style={{
                                    width: 8, height: 8, borderRadius: '50%',
                                    background: '#25D366',
                                    animation: 'pulse 1.5s ease-in-out infinite',
                                }} />
                                <p style={{ margin: 0, fontSize: 14, color: '#25D366', fontWeight: 500 }}>
                                    {t('Aguardando leitura do QR Code... ({s}s)', { s: qrModal.elapsed })}
                                </p>
                                <style>{`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }`}</style>
                            </div>
                        )}

                        {/* QR expirado (2 min) */}
                        {qrModal.elapsed > 120 && qrModal.qrcode && (
                            <div style={{
                                background: 'rgba(234,179,8,0.08)',
                                borderRadius: 12, padding: '10px 16px',
                                marginBottom: 16,
                                border: '1px solid rgba(234,179,8,0.2)',
                            }}>
                                <p style={{ margin: 0, fontSize: 14, color: 'var(--aviso-amarelo)', fontWeight: 500 }}>
                                    ⚠️ {t('QR Code pode ter expirado.')}
                                </p>
                            </div>
                        )}

                        {/* Botões */}
                        <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                            <button
                                onClick={() => qrModal.instanceId && abrirQR(qrModal.instanceId)}
                                style={{
                                    background: 'linear-gradient(135deg, #25D366, #128C7E)',
                                    color: '#fff', border: 'none', borderRadius: 12,
                                    padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                }}
                            >🔄 {t('Gerar novo QR')}</button>
                            <button
                                onClick={fecharQR}
                                style={{
                                    background: 'rgba(0,0,0,0.05)', color: 'var(--text-secondary)',
                                    border: 'none', borderRadius: 12,
                                    padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                }}
                            >{t('Fechar')}</button>
                        </div>
                    </div>
                </div>
            )}

            {/* ==================== Modal Confirmar Desconexão ==================== */}
            {confirmModal.open && (
                <div
                    style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0,0,0,0.5)', zIndex: 9999,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}
                    onClick={() => setConfirmModal(prev => ({ ...prev, open: false }))}
                >
                    <div
                        style={{
                            background: 'var(--bg-secondary)', borderRadius: 20, padding: '32px 28px',
                            maxWidth: 420, width: '90%', boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 12 }}>
                            ⚠️ {t('Confirmar')}
                        </div>
                        <div style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 24 }}>
                            {t(confirmModal.message)}
                        </div>
                        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
                            <button
                                onClick={() => setConfirmModal(prev => ({ ...prev, open: false }))}
                                style={{
                                    background: 'rgba(0,0,0,0.05)', color: 'var(--text-secondary)',
                                    border: 'none', borderRadius: 12,
                                    padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                }}
                            >{t('Cancelar')}</button>
                            <button
                                onClick={executarDesconectar}
                                style={{
                                    background: '#ef4444', color: '#fff',
                                    border: 'none', borderRadius: 12,
                                    padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 14,
                                }}
                            >{t('Sim, remover')}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
