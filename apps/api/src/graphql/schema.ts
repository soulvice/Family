import { createSchema } from 'graphql-yoga'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import { resolvers } from './resolvers/index.js'
import type { Context } from '../context.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const typeDefs = readFileSync(join(__dirname, 'schema.graphql'), 'utf-8')

export const schema = createSchema<Context>({ typeDefs, resolvers })
