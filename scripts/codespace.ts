import type { DemoPerson } from './database.ts'

/** The private web address GitHub gives port 3000, or null when this isn't a codespace. */
export const codespaceAddress = (env: NodeJS.ProcessEnv) =>
  env.CODESPACES === 'true' && env.CODESPACE_NAME
    ? `https://${env.CODESPACE_NAME}-3000.${env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || 'app.github.dev'}`
    : null

const roles = { admin: 'Admin', manager: 'Manager', accounting: 'Accounting', team_member: 'Team member' }

/** One page with everything needed to sign in, short enough to read on a phone. */
export const startHere = (address: string, people: Omit<DemoPerson, 'id'>[]) => `# AisleHive test site

## [Open the test site](${address})

${address}

Everyone here is made up. Only your GitHub account can open the address.

${[...new Set(people.map((p) => p.store))].map((store) => `## ${store}

${people.filter((p) => p.store === store).map((p) => `**${roles[p.role]}, ${p.name}**

- Email: \`${p.email}\`
- Password: \`${p.password}\`
- PIN: \`${p.pin}\`
`).join('\n')}`).join('\n')}
## When you're done

Stop the codespace at [github.com/codespaces](https://github.com/codespaces), so it doesn't use up free hours.
`
