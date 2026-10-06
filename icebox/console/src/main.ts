import { ConsoleShell } from './ConsoleShell.js'

const root = document.getElementById('iahp-console')
if (root === null) throw new Error('#iahp-console is missing from index.html')

const shell = new ConsoleShell(root)
void shell.start()
