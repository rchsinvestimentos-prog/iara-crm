// O nome do procedimento na língua de quem marca. Lista fixa, sem IA. Vale o que a clínica confirmou; enquanto ela não
// confirma, a cliente lê a sugestão daqui; sem sugestão, lê o nome original e a clínica é avisada.

import { detectarLingua, linguaDoIdioma, traducaoEmDia, type Lingua, type Traducoes } from '@/lib/lingua'

/** português | español | English. Os nomes que clínica brasileira mais usa. */
const COMUNS = `
Micropigmentação de sobrancelhas | Micropigmentación de cejas | Eyebrow micropigmentation
Micropigmentação de sobrancelhas fio a fio | Micropigmentación de cejas pelo a pelo | Hair-stroke eyebrow micropigmentation
Micropigmentação | Micropigmentación | Micropigmentation
Micropigmentação labial | Micropigmentación de labios | Lip micropigmentation
Micropigmentação de lábios | Micropigmentación de labios | Lip micropigmentation
Micropigmentação de olhos | Micropigmentación de ojos | Eyeliner micropigmentation
Micropigmentação capilar | Micropigmentación capilar | Scalp micropigmentation
Micropigmentação de aréola | Micropigmentación de areola | Areola micropigmentation
Sobrancelha fio a fio | Cejas pelo a pelo | Hair-stroke eyebrows
Sobrancelhas | Cejas | Eyebrows
Design de sobrancelhas | Diseño de cejas | Eyebrow shaping
Design de sobrancelhas com henna | Diseño de cejas con henna | Eyebrow shaping with henna
Henna de sobrancelhas | Henna de cejas | Eyebrow henna
Laminação de sobrancelhas | Laminado de cejas | Brow lamination
Retoque de micropigmentação | Retoque de micropigmentación | Micropigmentation touch-up
Retoque de sobrancelhas | Retoque de cejas | Eyebrow touch-up
Retoque | Retoque | Touch-up
Remoção de micropigmentação | Eliminación de micropigmentación | Micropigmentation removal
Remoção de tatuagem | Eliminación de tatuajes | Tattoo removal
Remoção a laser | Eliminación con láser | Laser removal
Hidratação labial | Hidratación de labios | Lip hydration
Hidra lips | Hidratación de labios | Lip hydration
Hidra gloss | Hydra gloss | Hydra gloss
Extensão de cílios | Extensiones de pestañas | Eyelash extensions
Alongamento de cílios | Extensiones de pestañas | Eyelash extensions
Lifting de cílios | Lifting de pestañas | Lash lift
Lash lifting | Lifting de pestañas | Lash lift
Manutenção de cílios | Mantenimiento de pestañas | Lash extension refill
Limpeza de pele | Limpieza facial | Facial cleansing
Limpeza de pele profunda | Limpieza facial profunda | Deep facial cleansing
Hidratação facial | Hidratación facial | Facial hydration
Peeling químico | Peeling químico | Chemical peel
Peeling de diamante | Peeling de diamante | Diamond peel
Microagulhamento | Microneedling | Microneedling
Toxina botulínica | Toxina botulínica | Botulinum toxin
Preenchimento labial | Relleno de labios | Lip filler
Preenchimento facial | Relleno facial | Facial filler
Preenchimento de olheiras | Relleno de ojeras | Under-eye filler
Preenchimento com ácido hialurônico | Relleno con ácido hialurónico | Hyaluronic acid filler
Harmonização facial | Armonización facial | Facial harmonization
Bioestimulador de colágeno | Bioestimulador de colágeno | Collagen biostimulator
Fios de PDO | Hilos PDO | PDO threads
Fios de sustentação | Hilos tensores | Thread lift
Skinbooster | Skinbooster | Skin booster
Lipo de papada | Lipólisis de papada | Double chin fat reduction
Enzimas para gordura localizada | Enzimas para grasa localizada | Fat-dissolving injections
Depilação a laser | Depilación láser | Laser hair removal
Depilação com cera | Depilación con cera | Waxing
Depilação | Depilación | Hair removal
Clareamento de manchas | Tratamiento de manchas | Dark spot treatment
Clareamento dental | Blanqueamiento dental | Teeth whitening
Drenagem linfática | Drenaje linfático | Lymphatic drainage
Massagem modeladora | Masaje reductor | Body contouring massage
Massagem relaxante | Masaje relajante | Relaxing massage
Radiofrequência | Radiofrecuencia | Radiofrequency
Ultrassom microfocado | Ultrasonido microfocalizado | Microfocused ultrasound
Criolipólise | Criolipólisis | Cryolipolysis
Camuflagem de estrias | Camuflaje de estrías | Stretch mark camouflage
Camuflagem de cicatriz | Camuflaje de cicatrices | Scar camouflage
Manicure | Manicura | Manicure
Pedicure | Pedicura | Pedicure
Manicure e pedicure | Manicura y pedicura | Manicure and pedicure
Unhas em gel | Uñas de gel | Gel nails
Alongamento de unhas | Extensión de uñas | Nail extensions
Maquiagem | Maquillaje | Makeup
Avaliação | Valoración | Consultation
Avaliação gratuita | Valoración gratuita | Free consultation
Consulta | Consulta | Consultation
Retorno | Revisión | Follow-up visit
Tricologia | Tricología | Trichology
Terapia capilar | Terapia capilar | Hair therapy`.trim().split('\n').map(l => l.split('|').map(x => x.trim()) as [string, string, string])

/** "Design de Sobrancelha" e "design sobrancelhas" são o mesmo nome: sem acento, sem "de", sem plural. */
const chave = (nome: string) => nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/).filter(p => p && !['de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na'].includes(p)).map(p => p.replace(/s$/, '')).join(' ')
const POR_CHAVE = new Map(COMUNS.map(c => [chave(c[0]), c]))

export function sugerirNome(nome: string, lingua: Lingua): string | null {
    const c = lingua === 'pt' ? undefined : POR_CHAVE.get(chave(nome))
    return c ? c[lingua === 'es' ? 1 : 2] : null
}

/** A língua em que as clientes abrem o link: a da clínica; se ela escreve em português, a do país. null = português. */
export function linguaDasClientes(idioma: string | null | undefined, pais: string | null | undefined): Exclude<Lingua, 'pt'> | null {
    const daClinica = linguaDoIdioma(idioma)
    if (daClinica !== 'pt') return daClinica
    return ({ ES: 'es', AR: 'es', PY: 'es', UY: 'es', US: 'en', GB: 'en' } as const)[(pais || '').toUpperCase() as 'ES'] ?? null
}

/** O que as clientes leem hoje e se vale perguntar. `falta` = o nome parece português e ninguém o traduziu. */
export function nomeParaAsClientes(nome: string, lingua: Lingua, traducoes: Traducoes | undefined): { leem: string; traduzido: boolean; falta: boolean; sugestao: string | null } {
    const feito = traducaoEmDia(traducoes?.[lingua], 'nome', nome), sugestao = sugerirNome(nome, lingua)
    const igual = !!sugestao && chave(sugestao) === chave(nome)
    return { leem: feito ?? sugestao ?? nome, traduzido: !!feito, falta: !feito && !igual && (!!sugestao || detectarLingua(nome) === 'pt'), sugestao }
}
