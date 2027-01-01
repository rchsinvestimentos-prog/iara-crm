// As chaves de `configuracoes` que liberam recurso pago ou desligam o robô (10/11/2026). Só o pagamento, o admin e a
// Maison mudam. Toda rota em que a PRÓPRIA clínica grava configuracoes passa o corpo por `semProtegidas`
// e grava só o resto (lib/juntar-configuracoes.ts): para essas chaves vale sempre o que já está no banco.
//   · pacote_voz_realista, pacote_clonagem — os upgrades de voz (lib/planos.ts → PACOTES; lib/engine/audio.ts lê);
//   · somente_painel — o plano Básico da Maison, sem robô (lib/sso-maison.ts; lib/engine/catraca.ts lê);
//   · pix_liberado, pix_valor — o PIX por exceção e o preço dele (app/api/pagamentos/checkout lê);
//   · pagamento_pendente_desde — a carência de 7 dias da cobrança (lib/pagamentos/pendencia.ts lê);
//   · saldoIndicacao, saques — o saldo das indicações e os saques (app/api/indicacoes calcula o saldo daqui).
//   · traducoes — os textos da clínica nas outras línguas (lib/traducoes.ts grava um por vez; a tela de voz devolvia o JSON velho).
//   · acompanhamentoDesde, acompanhamentoUltima, acompanhamentoPrazos, lembretes…, retornosEnviados — quem já recebeu cada mensagem automática e desde quando o
//     acompanhamento roda (lib/envio-automatico.ts): a tela aberta antes do envio devolvia a lista velha, e a mensagem repetia.
//   · diasFechados — os dias de semana em que a clínica não abre (lib/agenda/calculo.ts). Só PUT /api/clinica { diasFechados } muda: a tela de
//     voz aberta antes devolvia o JSON velho e reabria a segunda-feira.
//   · feriados — os dias que ela abriu ou fechou e se já decidiu (lib/feriados.ts). Só PUT /api/calendario/feriados e o
//     salvar do horário em PUT /api/clinica mudam: a tela de voz devolvia o JSON velho e reabria o dia.
//   · fichasEnviadas — quem já recebeu a ficha pela mão da clínica (PATCH /api/anamnese/enviar).
//   · lembreteRenovacao — a renovação de que a clínica já foi avisada (cron/lembrete-renovacao).
// As rotas do servidor que gravam essas chaves (pagamento, cobrança, saque) não passam por aqui.
export const CHAVES_PROTEGIDAS = [
    'pacote_voz_realista', 'pacote_clonagem', 'somente_painel',
    'pix_liberado', 'pix_valor', 'pagamento_pendente_desde', 'saldoIndicacao', 'saques', 'traducoes', 'diasFechados', 'feriados', 'fichasEnviadas',
    'acompanhamentoDesde', 'acompanhamentoUltima', 'acompanhamentoPrazos', 'lembretes', 'lembretes_2h', 'lembretesDia', 'lembretesAnamnese', 'lembretesPos', 'retornosEnviados', 'lembreteRenovacao',
] as const

/** Só as chaves que a clínica pode gravar. */
export const semProtegidas = (novo: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(novo).filter(([chave]) => !(CHAVES_PROTEGIDAS as readonly string[]).includes(chave)))
