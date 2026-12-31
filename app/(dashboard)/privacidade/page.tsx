'use client'

export default function PrivacidadePage() {
    return (
        <div className="max-w-3xl mx-auto py-8 px-4">
            <h1 className="text-2xl font-bold mb-6" style={{ color: 'var(--text-primary)' }}>Política de Privacidade — IARA</h1>
            <div className="prose prose-sm max-w-none space-y-4" style={{ color: 'var(--text-secondary, var(--text-muted))' }}>

                <p className="text-[11px] italic" style={{ color: 'var(--text-muted)' }}>Última atualização: Março de 2025 — Em conformidade com a LGPD (Lei 13.709/2018)</p>

                <h2 className="text-[15px] font-semibold mt-6" style={{ color: 'var(--text-primary)' }}>1. Dados Coletados</h2>
                <p className="text-[13px] leading-relaxed">Coletamos os seguintes dados:</p>
                <ul className="text-[13px] space-y-1 list-disc pl-5">
                    <li><strong>Da clínica contratante:</strong> nome, email, telefone, endereço, CNPJ, dados bancários (via Hotmart), procedimentos, preços, horários de funcionamento</li>
                    <li><strong>Dos pacientes (via WhatsApp):</strong> nome, número de telefone, mensagens enviadas e recebidas, áudios, fotos compartilhadas, histórico de agendamentos</li>
                    <li><strong>Dados de uso:</strong> logs de acesso ao painel, ações realizadas, configurações alteradas</li>
                </ul>

                <h2 className="text-[15px] font-semibold mt-6" style={{ color: 'var(--text-primary)' }}>2. Finalidade do Tratamento</h2>
                <p className="text-[13px] leading-relaxed">Os dados são utilizados para:</p>
                <ul className="text-[13px] space-y-1 list-disc pl-5">
                    <li>Operação do serviço de atendimento automatizado (IARA)</li>
                    <li>Agendamento e gestão de consultas</li>
                    <li>Melhoria contínua da qualidade das respostas da IA</li>
                    <li>Segurança e resolução de disputas (backup de conversas)</li>
                    <li>Comunicação com a clínica contratante</li>
                    <li>Cumprimento de obrigações legais</li>
                </ul>

                <h2 className="text-[15px] font-semibold mt-6" style={{ color: 'var(--text-primary)' }}>3. Base Legal (LGPD)</h2>
                <p className="text-[13px] leading-relaxed">
                    O tratamento de dados é fundamentado nas seguintes bases legais da LGPD:
                </p>
                <ul className="text-[13px] space-y-1 list-disc pl-5">
                    <li><strong>Execução de contrato</strong> (Art. 7°, V) — prestação do serviço contratado</li>
                    <li><strong>Legítimo interesse</strong> (Art. 7°, IX) — melhoria do serviço e segurança</li>
                    <li><strong>Cumprimento de obrigação legal</strong> (Art. 7°, II) — manutenção de registros</li>
                </ul>

                <h2 className="text-[15px] font-semibold mt-6" style={{ color: 'var(--text-primary)' }}>4. Armazenamento e Segurança</h2>
                <p className="text-[13px] leading-relaxed">
                    Os dados são armazenados em servidores com criptografia, acesso restrito por autenticação e monitoramento contínuo.
                    Todas as conversas do WhatsApp são armazenadas de forma segura e acessíveis apenas ao administrador da conta e à equipe técnica autorizada.
                </p>

                <h2 className="text-[15px] font-semibold mt-6" style={{ color: 'var(--text-primary)' }}>5. Compartilhamento</h2>
                <p className="text-[13px] leading-relaxed">
                    Os dados <strong>não são vendidos ou compartilhados</strong> com terceiros para fins de marketing.
                    Podem ser compartilhados apenas com:
                </p>
                <ul className="text-[13px] space-y-1 list-disc pl-5">
                    <li>Provedores de infraestrutura (hospedagem, banco de dados)</li>
                    <li>Provedores de IA (Anthropic e OpenAI, para processamento de mensagens)</li>
                    <li>Autoridades legais, quando exigido por lei</li>
                </ul>

                <h2 className="text-[15px] font-semibold mt-6" style={{ color: 'var(--text-primary)' }}>6. Direitos do Titular</h2>
                <p className="text-[13px] leading-relaxed">
                    Conforme a LGPD, o titular dos dados tem direito a:
                </p>
                <ul className="text-[13px] space-y-1 list-disc pl-5">
                    <li>Confirmação da existência de tratamento</li>
                    <li>Acesso aos dados</li>
                    <li>Correção de dados incompletos ou inexatos</li>
                    <li>Eliminação de dados desnecessários</li>
                    <li>Portabilidade dos dados</li>
                    <li>Revogação do consentimento</li>
                </ul>
                <p className="text-[13px] leading-relaxed">
                    Para exercer seus direitos, entre em contato pelo email: <strong>suporte@iara.click</strong>
                </p>

                <h2 className="text-[15px] font-semibold mt-6" style={{ color: 'var(--text-primary)' }}>7. Retenção de Dados</h2>
                <p className="text-[13px] leading-relaxed">
                    Os dados são mantidos durante a vigência do contrato e por <strong>12 meses</strong> após o cancelamento,
                    exceto quando houver obrigação legal de retenção por prazo superior.
                </p>

                <h2 className="text-[15px] font-semibold mt-6" style={{ color: 'var(--text-primary)' }}>8. Dados de Contas Google</h2>
                <p className="text-[13px] leading-relaxed">
                    A IARA pode se conectar à conta Google da clínica, sempre por autorização explícita da própria
                    clínica, para sincronizar a agenda. Nada é acessado sem essa autorização.
                </p>
                <p className="text-[13px] leading-relaxed mt-2">
                    <strong>O que acessamos e por quê:</strong>
                </p>
                <ul className="text-[13px] space-y-1 list-disc pl-5">
                    <li>
                        <strong>Google Agenda</strong> (<code className="text-[11px]">calendar.events</code>) — para criar,
                        alterar e cancelar os compromissos agendados pela IARA, e para consultar os horários já ocupados
                        antes de oferecer um horário à paciente. Não lemos nem alteramos eventos de outros calendários.
                    </li>
                    <li>
                        <strong>Google Contatos</strong> (<code className="text-[11px]">contacts.readonly</code>) — somente
                        leitura, e somente quando a clínica clica em importar contatos, para trazer nomes e telefones de
                        pacientes que já estavam na agenda dela. Nunca alteramos nem apagamos contatos.
                    </li>
                </ul>
                <p className="text-[13px] leading-relaxed mt-2">
                    <strong>Como guardamos:</strong> armazenamos apenas os tokens de acesso necessários para manter a
                    conexão, junto com o identificador do calendário escolhido. Os dados obtidos da conta Google são
                    usados exclusivamente para as funções descritas acima, dentro do painel da própria clínica.
                </p>
                <p className="text-[13px] leading-relaxed mt-2">
                    <strong>O que nunca fazemos:</strong> não vendemos dados do Google, não os usamos para publicidade,
                    não os transferimos a terceiros para outros fins e não os usamos para treinar modelos de
                    inteligência artificial. Nenhuma pessoa da nossa equipe lê esses dados, exceto quando estritamente
                    necessário para dar suporte a pedido da própria clínica, para cumprir a lei ou para investigar
                    abuso e falhas de segurança.
                </p>
                <p className="text-[13px] leading-relaxed mt-2">
                    O uso e a transferência de informações recebidas das APIs do Google pela IARA obedecem à{' '}
                    <a
                        href="https://developers.google.com/terms/api-services-user-data-policy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline"
                        style={{ color: 'var(--text-primary)' }}
                    >
                        Política de Dados do Usuário dos Serviços de API do Google
                    </a>
                    , incluindo os requisitos de Uso Limitado (<em>Limited Use</em>).
                </p>
                <p className="text-[13px] leading-relaxed mt-2">
                    <strong>Como desconectar:</strong> a clínica pode encerrar a conexão a qualquer momento no botão
                    “Desconectar” dentro do painel da IARA, ou em{' '}
                    <a
                        href="https://myaccount.google.com/permissions"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline"
                        style={{ color: 'var(--text-primary)' }}
                    >
                        myaccount.google.com/permissions
                    </a>
                    . Ao desconectar, os tokens são apagados dos nossos servidores.
                </p>

                <h2 className="text-[15px] font-semibold mt-6" style={{ color: 'var(--text-primary)' }}>9. Dados do Instagram</h2>
                <p className="text-[13px] leading-relaxed">
                    Quando a clínica conecta sua conta profissional do Instagram à IARA, coletamos:
                </p>
                <ul className="text-[13px] space-y-1 list-disc pl-5">
                    <li>
                        <strong>Mensagens diretas (DMs)</strong> — conteúdo das mensagens recebidas e enviadas, para
                        o atendimento automatizado feito em nome da clínica.
                    </li>
                    <li>
                        <strong>Comentários</strong> — conteúdo dos comentários nas publicações, para a resposta
                        automática configurada pela própria clínica.
                    </li>
                    <li>
                        <strong>Perfil de quem escreve</strong> — nome ou @ do Instagram, apenas para identificar a
                        pessoa dentro da conversa.
                    </li>
                </ul>
                <p className="text-[13px] leading-relaxed mt-2">
                    Esses dados são usados exclusivamente para responder mensagens em nome da clínica. Nunca são
                    vendidos, compartilhados com terceiros para marketing, usados para publicidade ou usados para
                    treinar modelos de inteligência artificial. A clínica pode revogar o acesso a qualquer momento,
                    desconectando a integração no painel da IARA.
                </p>
                <p className="text-[13px] leading-relaxed mt-2">
                    Para solicitar a exclusão dos seus dados, acesse{' '}
                    <a href="/legal/exclusao-de-dados" className="underline" style={{ color: 'var(--text-primary)' }}>
                        app.iara.click/legal/exclusao-de-dados
                    </a>.
                </p>

                <div className="mt-8 p-4 rounded-xl" style={{ backgroundColor: 'var(--bg-card, rgba(255,255,255,0.03))', border: '1px solid var(--border-subtle, rgba(255,255,255,0.06))' }}>
                    <p className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        Ao utilizar a IARA, você declara estar ciente e de acordo com esta Política de Privacidade.
                    </p>
                </div>
            </div>
        </div>
    )
}
