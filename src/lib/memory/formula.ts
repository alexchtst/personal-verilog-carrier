// Formulas for the memory generator, e.g. "i < 128 ? i : round(99.5 * sin(i))".
// Whole numbers stay exact at any size (bigint), the rest are normal numbers.

type Value = bigint | number
type Variables = Record<string, bigint>
type Expression = (variables: Variables) => Value

const MAX_BITS = 4096n

function limited(value: bigint) {
  if (BigInt.asIntN(Number(MAX_BITS), value) !== value) {
    throw new Error("the number gets too large")
  }
  return value
}

// Rounds down, but forgives the tiny errors of decimals (2.9999999999 is 3).
export function toWhole(value: Value) {
  if (typeof value === "bigint") return value
  if (!Number.isFinite(value)) throw new Error("the result is not a number")
  const nearest = Math.round(value)
  return BigInt(Math.abs(value - nearest) < 1e-9 ? nearest : Math.floor(value))
}

function arithmetic(
  exact: (a: bigint, b: bigint) => bigint,
  decimal: (a: number, b: number) => number
) {
  return (a: Value, b: Value): Value =>
    typeof a === "bigint" && typeof b === "bigint"
      ? limited(exact(a, b))
      : decimal(Number(a), Number(b))
}

function bitwise(apply: (a: bigint, b: bigint) => bigint) {
  return (a: Value, b: Value) => apply(toWhole(a), toWhole(b))
}

function divide(a: Value, b: Value): Value {
  if (Number(b) === 0) throw new Error("division by zero")
  // i / 2 keeps its decimals, so that i / depth works inside sin().
  if (typeof a === "bigint" && typeof b === "bigint" && a % b === 0n)
    return a / b
  return Number(a) / Number(b)
}

function remainder(a: Value, b: Value): Value {
  if (Number(b) === 0) throw new Error("division by zero")
  return typeof a === "bigint" && typeof b === "bigint"
    ? a % b
    : Number(a) % Number(b)
}

function power(a: Value, b: Value): Value {
  if (typeof a !== "bigint" || typeof b !== "bigint" || b < 0n) {
    return Number(a) ** Number(b)
  }
  // Checked before calculating, which could take forever.
  const bits = BigInt((a < 0n ? -a : a).toString(2).length)
  if (bits > 1n && (bits - 1n) * b > MAX_BITS) {
    throw new Error("the number gets too large")
  }
  return limited(a ** b)
}

function shift(a: Value, b: Value, left: boolean) {
  const count = toWhole(b)
  if (count < 0n || count > MAX_BITS)
    throw new Error("the shift is out of range")
  return left ? limited(toWhole(a) << count) : toWhole(a) >> count
}

const truth = (value: boolean) => (value ? 1n : 0n)

type Operator = (a: Value, b: Value) => Value
// From the weakest to the strongest, the same order as in Verilog.
const levels: Record<string, Operator>[] = [
  { "|": bitwise((a, b) => a | b) },
  { "^": bitwise((a, b) => a ^ b) },
  { "&": bitwise((a, b) => a & b) },
  // == also has to match a bigint with a number.
  {
    "==": (a, b) => truth(!(a < b) && !(a > b)),
    "!=": (a, b) => truth(a < b || a > b),
  },
  {
    "<": (a, b) => truth(a < b),
    "<=": (a, b) => truth(a <= b),
    ">": (a, b) => truth(a > b),
    ">=": (a, b) => truth(a >= b),
  },
  { "<<": (a, b) => shift(a, b, true), ">>": (a, b) => shift(a, b, false) },
  {
    "+": arithmetic(
      (a, b) => a + b,
      (a, b) => a + b
    ),
    "-": arithmetic(
      (a, b) => a - b,
      (a, b) => a - b
    ),
  },
  {
    "*": arithmetic(
      (a, b) => a * b,
      (a, b) => a * b
    ),
    "/": divide,
    "%": remainder,
  },
  { "**": power },
]

const functions: Record<
  string,
  { count: number; apply: (...args: Value[]) => Value }
> = {
  sin: { count: 1, apply: (a) => Math.sin(Number(a)) },
  cos: { count: 1, apply: (a) => Math.cos(Number(a)) },
  sqrt: { count: 1, apply: (a) => Math.sqrt(Number(a)) },
  abs: { count: 1, apply: (a) => (a < 0 ? -a : a) },
  floor: { count: 1, apply: toWhole },
  round: {
    count: 1,
    apply: (a) => (typeof a === "bigint" ? a : toWhole(Math.round(a))),
  },
  min: { count: 2, apply: (a, b) => (a < b ? a : b) },
  max: { count: 2, apply: (a, b) => (a > b ? a : b) },
}

const tokenPattern =
  /\s*(0x[0-9a-f_]+|0b[01_]+|\d[\d_]*(?:\.\d+)?|[a-z]\w*|\*\*|<<|>>|[<>=!]=|[-+*/%&|^~<>()?:,])/iy

function tokenize(text: string) {
  const tokens: string[] = []
  tokenPattern.lastIndex = 0
  const end = text.trimEnd().length
  while (tokenPattern.lastIndex < end) {
    const start = tokenPattern.lastIndex
    const match = tokenPattern.exec(text)
    if (!match) throw new Error(`can't read "${text.slice(start, end).trim()}"`)
    tokens.push(match[1])
  }
  return tokens
}

// Reads a formula once, so that it can be calculated for many addresses.
export function compileFormula(text: string, variables: string[]): Expression {
  const tokens = tokenize(text)
  let position = 0

  const accept = (token: string) => tokens[position] === token && !!++position
  function expect(token: string) {
    if (accept(token)) return
    const found = tokens[position]
    throw new Error(
      found ? `expected "${token}" before "${found}"` : `"${token}" is missing`
    )
  }

  function choice(): Expression {
    const condition = binary(0)
    if (!accept("?")) return condition
    const yes = choice()
    expect(":")
    const no = choice()
    return (v) => (Number(condition(v)) !== 0 ? yes(v) : no(v))
  }

  function binary(level: number): Expression {
    if (level === levels.length) return unary()
    let left = binary(level + 1)
    for (;;) {
      const token = tokens[position]
      if (token === undefined || !Object.hasOwn(levels[level], token))
        return left
      const operator = levels[level][token]
      position++
      const a = left
      const b = binary(level + 1)
      left = (v) => operator(a(v), b(v))
    }
  }

  function unary(): Expression {
    if (accept("-")) {
      const value = unary()
      return (v) => -value(v)
    }
    if (accept("~")) {
      const value = unary()
      return (v) => ~toWhole(value(v))
    }
    return primary()
  }

  function primary(): Expression {
    const token = tokens[position++]
    if (token === undefined) throw new Error("it isn't complete")
    if (token === "(") {
      const inner = choice()
      expect(")")
      return inner
    }
    if (/^\d/.test(token)) {
      const digits = token.replaceAll("_", "")
      const value = digits.includes(".") ? Number(digits) : BigInt(digits)
      return () => value
    }
    if (Object.hasOwn(functions, token)) {
      const { count, apply } = functions[token]
      expect("(")
      const args = [choice()]
      while (accept(",")) args.push(choice())
      expect(")")
      if (args.length !== count) {
        throw new Error(
          `${token}() needs ${count} value${count > 1 ? "s" : ""}`
        )
      }
      return (v) => apply(...args.map((arg) => arg(v)))
    }
    if (token === "pi") return () => Math.PI
    if (variables.includes(token)) return (v) => v[token]
    throw new Error(
      /^[a-z]/i.test(token)
        ? `unknown name "${token}"`
        : `unexpected "${token}"`
    )
  }

  const formula = choice()
  if (position < tokens.length) {
    throw new Error(`unexpected "${tokens[position]}"`)
  }
  return formula
}
