// Finds connections by the names of the pins, for the testbenches of the flow
// generator.

import { isActiveLow, isClockName, isResetName } from "../behavior/behavior.ts"
import {
  CLOCK_GENERATOR,
  clockGenerators,
  connectionProblem,
  hasConnection,
  type Design,
  type ModuleNode,
  type Port,
} from "./flow-design.ts"

export type Link = {
  source: string
  sourceHandle: string
  target: string
  targetHandle: string
}

// o_valid and i_valid are both "valid".
const bare = (name: string) =>
  name.toLowerCase().replace(/^(i|o|in|out)_|_(i|o|in|out)$/g, "")
// For every input that nothing drives yet. With `only` just the lines from and to
// that block, for when it's added. With `loose` o_valid also fits i_valid. Where
// more than one pin fits, it's left open.
export function findLinks(
  design: Design,
  { only, loose = false }: { only?: string; loose?: boolean } = {}
): Link[] {
  const blocks = design.nodes.filter(
    (node): node is ModuleNode => node.type === "module"
  )
  const generators = clockGenerators(design)
  const links: Link[] = []

  for (const block of blocks) {
    for (const port of block.data.ports) {
      if (port.direction !== "input") continue
      if (hasConnection(design.edges, block.id, port.name)) continue
      const sourceOf = (
        nodes: ModuleNode[],
        fits: (output: Port) => boolean
      ) => {
        const found = nodes.flatMap((node) =>
          node.id === block.id
            ? []
            : node.data.ports
                .filter(
                  (output) =>
                    output.direction === "output" &&
                    output.width === port.width &&
                    fits(output)
                )
                .map(({ name }) => ({ node, name }))
        )
        return found.length === 1 ? found[0] : undefined
      }
      const others = blocks.filter(
        ({ data }) => data.module !== CLOCK_GENERATOR
      )
      const isSame = ({ name }: Port) => name === port.name
      const isClock = port.width === 1 && isClockName(port.name)
      const isReset = port.width === 1 && isResetName(port.name)
      const source =
        sourceOf(others, isSame) ??
        sourceOf(generators, isSame) ??
        // i_clk and aresetn don't have the same name, but are clear. With more
        // clocks they aren't.
        (isClock
          ? sourceOf(generators, ({ name }) => name === "clk")
          : isReset
            ? sourceOf(
                generators,
                ({ name }) =>
                  name === (isActiveLow(port.name) ? "rst_n" : "rst")
              )
            : loose
              ? sourceOf(others, ({ name }) => bare(name) === bare(port.name))
              : undefined)
      if (!source) continue
      if (only && only !== block.id && only !== source.node.id) continue
      const link = {
        source: source.node.id,
        sourceHandle: source.name,
        target: block.id,
        targetHandle: port.name,
      }
      if (!connectionProblem(design, link)) links.push(link)
    }
  }
  return links
}
