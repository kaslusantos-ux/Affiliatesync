// Teste Contas-1 sem exibir segredos: usa arquivo temporario.
process.env.CONTAS_ARQUIVO = '/tmp/contas-teste-painel.json';
const fs = require('fs'); try { fs.unlinkSync(process.env.CONTAS_ARQUIVO); } catch (e) {}
const contas = require('./contas');
(async () => {
const convite = await contas.gerarConvite('mariana');
let conviteErradoBloqueado = false;
try { await contas.cadastrarPrimeiroAcesso('mariana', 'ERRADO00', 'senha-teste-mariana'); } catch (e) { conviteErradoBloqueado = e.status === 401; }
const cadastrada = await contas.cadastrarPrimeiroAcesso('mariana', convite.codigoConvite, 'senha-teste-mariana');
const loginOk = await contas.autenticar('mariana', 'senha-teste-mariana');
const loginErrado = await contas.autenticar('mariana', 'outra-senha');
const lista = await contas.listarContas();
console.log(JSON.stringify({ conviteErradoBloqueado: conviteErradoBloqueado, cadastrada: cadastrada, loginOk: Boolean(loginOk), loginErradoBloqueado: loginErrado === null, adminPodeEnviarOficial: lista.find(c => c.id === 'lucas-barbara').podeEnviarGrupoOficial, patriciaPodeEnviarOficial: lista.find(c => c.id === 'patricia').podeEnviarGrupoOficial, marianaPodeEnviarOficial: lista.find(c => c.id === 'mariana').podeEnviarGrupoOficial, rafaelPodeEnviarOficial: lista.find(c => c.id === 'rafael').podeEnviarGrupoOficial }, null, 2));})().catch((e) => { console.error(e.message); process.exit(1); });
