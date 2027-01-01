import { Fragment } from 'react'

/** Frase inteira numa tradução só, com **isto** em negrito. */
export default function Negrito({ children }: { children: string }) {
    return <>{children.split('**').map((p, i) => i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>)}</>
}
