const MAX_ITENS_TELA_CHAT = 60;
const LIMIAR_SCROLL_PX = 80;
const INTERVALO_ATUALIZACAO_TEMPO_MS = 30000;

// Indicador de sincronização por plataforma (bolinha + "atualizado há Xs").
// O backend (hub.py) renova plataforma.atualizadoEm a cada poll/evento
// bem-sucedido; o poll de viewers roda a cada 15s e, em falha, faz backoff
// pra 45s. Então: até 30s = normal (verde), 30-60s = atrasando (amarelo),
// >60s ou sem carimbo = travado/desconectado (vermelho).
const SYNC_VERDE_MAX_MS = 30000;
const SYNC_AMARELO_MAX_MS = 60000;
const INTERVALO_CHECK_SYNC_MS = 2000;

function formatarNumero(valor) {
  return valor == null ? '—' : Number(valor).toLocaleString('pt-BR');
}

// Emotes da Kick chegam embutidos no texto da mensagem, no formato bruto
// "[emote:ID:Nome]" (a Kick não manda imagem nenhuma, só isso) - CDN pública
// deles pra buscar a imagem pelo ID: https://files.kick.com/emotes/{id}/
// fullsize (confirmado batendo o ID de um emote real visto ao vivo no chat).
const REGEX_EMOTE_KICK = /\[emote:(\d+):([^\]]*)\]/g;

function urlEmoteKick(id) {
  return `https://files.kick.com/emotes/${id}/fullsize`;
}

/**
 * Preenche `elemento` com o texto da mensagem, trocando cada
 * "[emote:ID:Nome]" por um <img> - resto do texto vira nó de texto normal
 * ao redor. Via createTextNode/createElement (não innerHTML) de propósito:
 * o texto vem de mensagem de chat de terceiros, não pode virar HTML.
 */
function preencherMensagemComEmotes(elemento, texto) {
  const valor = texto || '';
  let ultimoIndice = 0;

  for (const match of valor.matchAll(REGEX_EMOTE_KICK)) {
    const [completo, id, nome] = match;
    const indice = match.index ?? 0;

    if (indice > ultimoIndice) {
      elemento.appendChild(document.createTextNode(valor.slice(ultimoIndice, indice)));
    }

    const img = document.createElement('img');
    img.src = urlEmoteKick(id);
    img.alt = nome || `emote ${id}`;
    if (nome) img.title = nome;
    img.className = 'emote-kick';
    elemento.appendChild(img);

    ultimoIndice = indice + completo.length;
  }

  if (ultimoIndice < valor.length) {
    elemento.appendChild(document.createTextNode(valor.slice(ultimoIndice)));
  }
}

function formatarTempoRelativo(timestampMs) {
  const diffMin = Math.floor((Date.now() - timestampMs) / 60000);
  if (diffMin < 1) return 'agora';
  if (diffMin < 60) return `há ${diffMin}min`;

  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH}h`;

  const diffD = Math.floor(diffH / 24);
  if (diffD < 30) return `há ${diffD}d`;

  return new Date(timestampMs).toLocaleDateString('pt-BR');
}

// Kick/Twitch mostram o ícone de marca de verdade via mask-image em CSS (ver
// style.css) - sem letra. StreamElements continua no monograma de letra.
const LETRA_POR_PLATAFORMA = { streamelements: '$', livepix: 'L' };

function iconeMini(plataforma, { sub = false } = {}) {
  const span = document.createElement('span');
  span.className = `icone-plataforma-mini ${plataforma}${sub ? ' sub' : ''}`;
  span.setAttribute('aria-hidden', 'true');
  const letra = LETRA_POR_PLATAFORMA[plataforma];
  if (letra) span.textContent = letra;
  return span;
}

// Perfil na própria plataforma, a partir do mesmo indicador (K/T) que já
// identifica cada linha - StreamElements não entra aqui (doação não tem
// perfil de Kick/Twitch garantido por trás do nome mostrado).
const URL_PERFIL_POR_PLATAFORMA = {
  kick: (usuario) => `https://kick.com/${encodeURIComponent(usuario)}`,
  twitch: (usuario) => `https://www.twitch.tv/${encodeURIComponent(usuario)}`,
};

function criarNomeUsuario(item) {
  const montarUrl = URL_PERFIL_POR_PLATAFORMA[item.plataforma];

  if (!item.usuario || !montarUrl) {
    const span = document.createElement('span');
    span.className = 'item-usuario';
    span.textContent = item.usuario || '(anônimo)';
    return span;
  }

  const link = document.createElement('a');
  link.className = 'item-usuario';
  link.href = montarUrl(item.usuario);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = item.usuario;
  return link;
}

function textoAtividade(item) {
  if (item.tipo === 'seguidor') return 'seguiu o canal';
  if (item.tipo === 'inscricao') {
    // Resub da Twitch já vem com o detalhe pronto pra virar a frase inteira
    // ("renovou por X meses: mensagem") - "se inscreveu (renovou por...)"
    // ficava redundante. Kick e a primeira inscrição (com/sem presente)
    // continuam como antes.
    if (item.plataforma === 'twitch' && (item.detalhe === 'renovação' || item.detalhe?.startsWith('renovou por'))) {
      return item.detalhe;
    }
    return item.detalhe ? `se inscreveu (${item.detalhe})` : 'se inscreveu';
  }
  if (item.tipo === 'raid') return item.detalhe ? `fez raid com ${item.detalhe} viewers` : 'fez raid';
  if (item.tipo === 'doacao') return item.detalhe ? `doou ${item.detalhe}` : 'doou';
  return item.tipo;
}

function atualizarCard(plataforma, dados) {
  const card = document.getElementById(`card-${plataforma}`);
  if (!card) return;

  if ('aoVivo' in dados) {
    card.querySelector('.ao-vivo').dataset.aoVivo = String(Boolean(dados.aoVivo));
  }
  for (const campo of ['viewers', 'seguidores', 'inscritos']) {
    if (campo in dados) {
      card.querySelector(`[data-campo="${campo}"]`).textContent = formatarNumero(dados[campo]);
    }
  }
  if ('atualizadoEm' in dados && dados.atualizadoEm != null) {
    card.dataset.atualizadoEm = String(dados.atualizadoEm);
    atualizarIndicadorSyncDoCard(card); // reflete na hora, sem esperar o tick
  }
}

// Bolinha verde/amarela/vermelha + "atualizado há Xs" de um card de
// plataforma, a partir de card.dataset.atualizadoEm (carimbado pelo backend
// a cada sync bem-sucedido). Sem carimbo ainda = "sem dados" / vermelho.
function atualizarIndicadorSyncDoCard(card) {
  const indicador = card.querySelector('.sync-status');
  if (!indicador) return;

  const carimbo = Number(card.dataset.atualizadoEm);
  if (!Number.isFinite(carimbo) || carimbo <= 0) {
    indicador.dataset.estado = 'desconhecido';
    indicador.querySelector('.sync-texto').textContent = 'sem dados';
    indicador.title = 'sem dados';
    return;
  }

  const idadeMs = Date.now() - carimbo;
  const estado = idadeMs <= SYNC_VERDE_MAX_MS ? 'verde' : idadeMs <= SYNC_AMARELO_MAX_MS ? 'amarelo' : 'vermelho';
  indicador.dataset.estado = estado;

  const seg = Math.max(0, Math.round(idadeMs / 1000));
  const texto = seg < 60 ? `atualizado há ${seg}s` : `atualizado há ${Math.floor(seg / 60)}min`;
  indicador.querySelector('.sync-texto').textContent = texto;
  indicador.title = texto;
}

function atualizarIndicadoresSync() {
  for (const plataforma of ['kick', 'twitch']) {
    const card = document.getElementById(`card-${plataforma}`);
    if (card) atualizarIndicadorSyncDoCard(card);
  }
}

// mutado: true|false|null (null = desconhecido, ver hub.py). Indicador ainda
// não validado com uma live de verdade (relatos de bug do voiceStateUpdate
// em algumas versões do discord.js - ver kakazim-bot: discord/muteStatus.js).
function atualizarDiscordIndicador(dados) {
  const indicador = document.getElementById('indicador-discord');
  if (!indicador || !dados || !('mutado' in dados)) return;

  const mutado = dados.mutado;
  indicador.dataset.mutado = mutado === true ? 'true' : mutado === false ? 'false' : 'desconhecido';
  indicador.querySelector('.rotulo').textContent = mutado === true ? 'Mutado' : mutado === false ? 'Ativo' : 'Discord';
}

// Ícone de "repetir/reexibir" por item (qualquer um da lista, não só o mais
// recente) - manda o próprio item (tipo/plataforma/usuario/detalhe) pro
// backend local, que repassa pro kakazim-bot mostrar o alerta de novo na
// AlertBox da StreamElements (ver kakazim_panel/streamelements.py e
// server.js: /api/streamelements/repetir-evento). Generaliza o botão
// "Repetir Alerta LivePix" do Stream Deck (que só repete o ÚLTIMO alerta da
// LivePix, sem escolha de qual) pra qualquer evento desta lista.
function botaoRepetirAtividade(item) {
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'botao-repetir';
  botao.title = 'Repetir o alerta desse evento';
  botao.setAttribute('aria-label', 'Repetir o alerta desse evento');
  botao.textContent = '🔁';

  botao.addEventListener('click', async () => {
    if (botao.disabled) return;
    botao.disabled = true;

    try {
      const resposta = await fetch('/api/atividades/repetir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipo: item.tipo,
          plataforma: item.plataforma,
          usuario: item.usuario,
          detalhe: item.detalhe,
        }),
      });
      const corpo = await resposta.json().catch(() => ({}));
      if (!resposta.ok) throw new Error(corpo.erro || `Falha ao repetir (HTTP ${resposta.status})`);

      botao.textContent = '✅';
      botao.title = 'Alerta repetido!';
    } catch (erro) {
      console.error('Falha ao repetir alerta:', erro);
      botao.textContent = '⚠️';
      botao.title = erro.message || String(erro);
    } finally {
      setTimeout(() => {
        botao.textContent = '🔁';
        botao.title = 'Repetir o alerta desse evento';
        botao.disabled = false;
      }, 2500);
    }
  });

  return botao;
}

function criarItemAtividade(item) {
  const li = document.createElement('li');
  li.dataset.timestamp = String(item.timestamp);
  li.appendChild(iconeMini(item.plataforma));
  li.appendChild(criarNomeUsuario(item));

  const detalhe = document.createElement('span');
  detalhe.className = 'item-detalhe';
  detalhe.textContent = textoAtividade(item);
  li.appendChild(detalhe);

  const tempo = document.createElement('span');
  tempo.className = 'item-tempo';
  tempo.textContent = formatarTempoRelativo(item.timestamp);
  li.appendChild(tempo);

  // O alerta da LivePix se repete pelo botão "Repetir alerta LivePix" do Stream Deck.
  if (item.plataforma !== 'livepix') li.appendChild(botaoRepetirAtividade(item));

  return li;
}

// Itens novos (evento ao vivo, ou cada item do snapshot inicial processado em
// ordem cronológica) sempre entram no topo - a lista fica com o mais novo em
// cima e o mais antigo embaixo, igual outros feeds de atividade.
function prependAtividade(item) {
  const lista = document.getElementById('lista-atividades');
  lista.querySelector('.item-vazio')?.remove();
  lista.prepend(criarItemAtividade(item));
}

// Página mais antiga carregada pelo scroll infinito entra embaixo, na mesma
// ordem (mais novo do lote primeiro) - ver carregarAtividadesAntigas.
function anexarAtividadeAntiga(item) {
  const lista = document.getElementById('lista-atividades');
  lista.querySelector('.item-vazio')?.remove();
  lista.appendChild(criarItemAtividade(item));
}

function atualizarTemposRelativos() {
  for (const li of document.querySelectorAll('#lista-atividades li[data-timestamp]')) {
    const tempo = li.querySelector('.item-tempo');
    if (tempo) tempo.textContent = formatarTempoRelativo(Number(li.dataset.timestamp));
  }
}

// Estado do "carregar mais" (scroll infinito) da Atividade recente - o
// snapshot/eventos ao vivo só trazem os itens mais recentes (ver
// hub.TAMANHO_SNAPSHOT_HISTORICO no backend); o resto do histórico completo
// vem sob demanda de GET /api/atividades.
const paginacaoAtividades = { carregando: false, esgotado: false, maisAntigo: null };

async function carregarAtividadesAntigas() {
  if (paginacaoAtividades.carregando || paginacaoAtividades.esgotado) return;
  if (paginacaoAtividades.maisAntigo == null) return;

  paginacaoAtividades.carregando = true;
  try {
    const resposta = await fetch(`/api/atividades?antes=${paginacaoAtividades.maisAntigo}&limite=50`);
    if (!resposta.ok) return;
    const { itens } = await resposta.json();

    if (!itens || itens.length === 0) {
      paginacaoAtividades.esgotado = true;
      return;
    }

    for (const item of itens) anexarAtividadeAntiga(item);
    paginacaoAtividades.maisAntigo = itens[itens.length - 1].timestamp;
  } catch (erro) {
    console.error('Falha ao carregar atividades antigas:', erro);
  } finally {
    paginacaoAtividades.carregando = false;
  }
}

function aoRolarListaAtividades() {
  const lista = document.getElementById('lista-atividades');
  const distanciaDoFim = lista.scrollHeight - lista.scrollTop - lista.clientHeight;
  if (distanciaDoFim < LIMIAR_SCROLL_PX) carregarAtividadesAntigas();
}

function adicionarChat(item, { autoScroll = true } = {}) {
  const lista = document.getElementById('lista-chat');
  lista.querySelector('.item-vazio')?.remove();

  const li = document.createElement('li');
  li.appendChild(iconeMini(item.plataforma, { sub: Boolean(item.sub) }));

  const usuario = criarNomeUsuario(item);
  if (item.cor) usuario.style.color = item.cor;
  li.appendChild(usuario);

  // Mensagens que o próprio bot mandou (via /api/kick/enviar-mensagem) não
  // vêm de um espectador real - marca visualmente pra não parecer que foi
  // alguém do chat. Ver origem: "bot_local" em kakazim_panel/hub.py.
  if (item.origem === 'bot_local') {
    const badge = document.createElement('span');
    badge.className = 'badge-bot';
    badge.textContent = 'bot';
    li.appendChild(badge);
  }

  const mensagem = document.createElement('span');
  preencherMensagemComEmotes(mensagem, item.mensagem);
  li.appendChild(mensagem);

  lista.appendChild(li);
  while (lista.children.length > MAX_ITENS_TELA_CHAT) {
    lista.removeChild(lista.firstChild);
  }

  if (autoScroll) lista.scrollTop = lista.scrollHeight;
}

// Só o texto mostrado na tela - o identificador interno ("nome", usado como
// chave de estado.automacoes e em data-nome) continua sendo o mesmo que a
// API de status já usa (cs2-scene-switcher). Automação futura sem rótulo
// aqui cai no próprio "nome" cru (ver fallback abaixo).
const ROTULOS_AUTOMACAO = {
  'cs2-scene-switcher': 'CS-Auto',
};

// Checklist antes da live (kakazim_panel/checklist.py): um chip por item,
// verde (ok), vermelho (problema) ou cinza (sem dado ainda). Passar o mouse
// mostra a explicação. "Microfone trocou de aparelho" aceita o novo no clique.
function atualizarChecklist(itens) {
  const lista = document.getElementById('lista-checklist');
  if (!lista) return;
  // Engrenagem do topo fica vermelha se qualquer item estiver com problema.
  const problema = (itens || []).some((item) => item.ok === false);
  const engrenagem = document.getElementById('botao-engrenagem');
  if (engrenagem) {
    engrenagem.dataset.alerta = String(problema);
    engrenagem.title = problema ? 'Tem algo fora do lugar - clique para ver' : 'Configurações';
  }
  lista.innerHTML = '';
  for (const item of itens || []) {
    const chip = document.createElement('li');
    chip.className = 'chip-automacao';
    chip.dataset.ligado = item.ok === null ? 'desconhecido' : String(item.ok);
    chip.title = item.dica || '';
    chip.innerHTML = '<span class="bolinha"></span><span class="rotulo"></span>';
    chip.querySelector('.rotulo').textContent = item.texto;
    if (item.texto === 'Microfone trocou de aparelho') {
      chip.classList.add('chip-clicavel');
      chip.addEventListener('click', async () => {
        if (!confirm('O microfone novo é o certo? Ele passa a ser o esperado.')) return;
        await fetch('/api/checklist/aceitar-microfone', { method: 'POST' });
      });
    }
    lista.appendChild(chip);
  }
}

function atualizarAutomacao(nome, dados) {
  const lista = document.getElementById('lista-automacoes');
  let chip = lista.querySelector(`[data-nome="${nome}"]`);

  if (!chip) {
    chip = document.createElement('li');
    chip.className = 'chip-automacao';
    chip.dataset.nome = nome;
    chip.innerHTML = `<span class="bolinha"></span><span class="rotulo"></span>`;
    lista.appendChild(chip);
  }

  const rotulo = ROTULOS_AUTOMACAO[nome] ?? nome;
  chip.dataset.ligado = String(Boolean(dados.ligado));
  chip.querySelector('.rotulo').textContent = `${rotulo}: ${dados.ligado ? 'ligado' : 'desligado'}`;
}

function renderizarSnapshot(estado) {
  atualizarCard('kick', estado.kick);
  atualizarCard('twitch', estado.twitch);
  atualizarDiscordIndicador(estado.discord);

  const listaAtividades = document.getElementById('lista-atividades');
  listaAtividades.innerHTML = '';
  paginacaoAtividades.carregando = false;
  paginacaoAtividades.esgotado = false;
  if (estado.atividades.length === 0) {
    listaAtividades.innerHTML = '<li class="item-vazio">Sem atividade ainda.</li>';
    paginacaoAtividades.maisAntigo = null;
  } else {
    // estado.atividades vem em ordem cronológica crescente (mais antigo
    // primeiro) - processar nessa ordem com prepend deixa o mais novo no
    // topo, igual um evento ao vivo chegando.
    for (const item of estado.atividades) prependAtividade(item);
    paginacaoAtividades.maisAntigo = estado.atividades[0].timestamp;
  }

  const listaChat = document.getElementById('lista-chat');
  listaChat.innerHTML = '';
  if (estado.chat.length === 0) {
    listaChat.innerHTML = '<li class="item-vazio">Sem mensagens ainda.</li>';
  } else {
    for (const item of estado.chat) adicionarChat(item, { autoScroll: false });
    listaChat.scrollTop = listaChat.scrollHeight;
  }

  for (const [nome, dados] of Object.entries(estado.automacoes)) atualizarAutomacao(nome, dados);
  atualizarChecklist(estado.checklist);
  atualizarMicrofones(estado.microfones);
}

// Backend Python (script de OBS) usa SSE em vez de WebSocket - servidor HTTP
// so de biblioteca padrao nao tem um servidor WS pronto, e SSE (so precisa de
// uma resposta HTTP de vida longa) cobre exatamente o mesmo caso de uso de
// "servidor empurra atualizacoes pro navegador" sem precisar de handshake/
// framing proprio. O resto deste arquivo (renderizacao) nao mudou nada.
function conectar() {
  const es = new EventSource('/events');

  es.addEventListener('message', (evento) => {
    const mensagem = JSON.parse(evento.data);

    if (mensagem.tipo === 'snapshot') renderizarSnapshot(mensagem.dados);
    else if (mensagem.tipo === 'stats' && mensagem.plataforma === 'discord') atualizarDiscordIndicador(mensagem.dados);
    else if (mensagem.tipo === 'stats') atualizarCard(mensagem.plataforma, mensagem.dados);
    else if (mensagem.tipo === 'atividade') prependAtividade(mensagem.item);
    else if (mensagem.tipo === 'chat') adicionarChat(mensagem.item);
    else if (mensagem.tipo === 'automacao') atualizarAutomacao(mensagem.nome, mensagem.dados);
    else if (mensagem.tipo === 'checklist') atualizarChecklist(mensagem.itens);
    else if (mensagem.tipo === 'microfones') atualizarMicrofones(mensagem.dados);
  });

  // EventSource já tenta reconectar sozinho, mas de forma menos previsível -
  // fechamos explicitamente e recriamos pra ter o mesmo comportamento
  // simples e previsível de antes (com WebSocket).
  es.addEventListener('error', () => {
    es.close();
    setTimeout(conectar, 3000);
  });
}

// Caixa de texto embaixo do Chat - manda pro canal do próprio streamer, na
// plataforma escolhida no seletor ao lado do cabeçalho "Chat"
// (POST /api/chat/mensagem, ver kakazim_panel/http_server.py). A mensagem
// enviada não é ecoada aqui na hora: ela chega pelo mesmo caminho de sempre
// (relay da Kick / EventSub da Twitch) alguns instantes depois, igual
// qualquer outra mensagem do chat - mandar e já mostrar na lista faria
// duplicar quando o evento de verdade chegasse.
function configurarEnvioChat() {
  const form = document.getElementById('form-chat-enviar');
  const input = document.getElementById('chat-mensagem');
  const seletor = document.getElementById('chat-plataforma');
  const status = document.getElementById('chat-enviar-status');

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const mensagem = input.value.trim();
    if (!mensagem) return;

    input.disabled = true;
    status.dataset.erro = 'false';
    status.textContent = 'Enviando…';

    try {
      const resposta = await fetch('/api/chat/mensagem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plataforma: seletor.value, message: mensagem }),
      });
      const corpo = await resposta.json().catch(() => ({}));
      if (!resposta.ok) throw new Error(corpo.erro || `Falha ao enviar (HTTP ${resposta.status})`);

      input.value = '';
      status.textContent = '';
    } catch (erro) {
      status.dataset.erro = 'true';
      status.textContent = erro.message || String(erro);
    } finally {
      input.disabled = false;
      input.focus();
    }
  });
}

// Divisória arrastável entre Chat e Atividade recente - a proporção muda ao
// vivo via --largura-chat (percentual, ver .painel em style.css), então um
// painel cresce EXATAMENTE na proporção que o outro encolhe (mesma faixa de
// espaço total, só a fronteira entre os dois se move). LARGURA_MINIMA_PX
// garante que nenhum lado consiga sumir - o clamp usa o percentual
// equivalente a esse mínimo em pixels na largura atual do painel, então
// continua correto mesmo se a janela/Browser Source for redimensionada
// depois. Persistido em localStorage pra sobreviver a um reload/restart do
// OBS.
function configurarDivisoriaResizavel() {
  const painel = document.querySelector('.painel');
  const divisoria = document.getElementById('divisoria-chat-feed');
  if (!painel || !divisoria) return;

  const CHAVE_LARGURA = 'kakazim-painel-largura-chat-pct';
  const LARGURA_MINIMA_PX = 240;
  const LARGURA_PADRAO_PCT = 50;

  function aplicarLarguraPct(pct) {
    painel.style.setProperty('--largura-chat', `${pct}%`);
  }

  function larguraMinimaPct(larguraPainelPx) {
    // Mínimo dos dois lados (a coluna direita também não pode sumir) -
    // 10px a mais de folga pela própria divisória entre as colunas.
    return ((LARGURA_MINIMA_PX + 10) / larguraPainelPx) * 100;
  }

  const larguraSalva = Number(localStorage.getItem(CHAVE_LARGURA));
  aplicarLarguraPct(Number.isFinite(larguraSalva) && larguraSalva > 0 ? larguraSalva : LARGURA_PADRAO_PCT);

  let larguraAtualPct = Number.isFinite(larguraSalva) && larguraSalva > 0 ? larguraSalva : LARGURA_PADRAO_PCT;

  function moverPara(clientX) {
    const retangulo = painel.getBoundingClientRect();
    const minimo = larguraMinimaPct(retangulo.width);
    let pct = ((clientX - retangulo.left) / retangulo.width) * 100;
    pct = Math.min(100 - minimo, Math.max(minimo, pct));
    larguraAtualPct = pct;
    aplicarLarguraPct(pct);
  }

  divisoria.addEventListener('pointerdown', (evento) => {
    divisoria.setPointerCapture(evento.pointerId);
    painel.dataset.arrastando = 'true';
    evento.preventDefault();
  });

  divisoria.addEventListener('pointermove', (evento) => {
    if (painel.dataset.arrastando !== 'true') return;
    moverPara(evento.clientX);
  });

  function soltar(evento) {
    if (painel.dataset.arrastando !== 'true') return;
    painel.dataset.arrastando = 'false';
    divisoria.releasePointerCapture(evento.pointerId);
    localStorage.setItem(CHAVE_LARGURA, String(larguraAtualPct));
  }

  divisoria.addEventListener('pointerup', soltar);
  divisoria.addEventListener('pointercancel', soltar);

  // Teclado (acessibilidade) - seta esquerda/direita move em passos de 2%,
  // já respeitando o mesmo mínimo do drag.
  divisoria.addEventListener('keydown', (evento) => {
    if (evento.key !== 'ArrowLeft' && evento.key !== 'ArrowRight') return;
    evento.preventDefault();
    const retangulo = painel.getBoundingClientRect();
    const minimo = larguraMinimaPct(retangulo.width);
    const passo = evento.key === 'ArrowLeft' ? -2 : 2;
    larguraAtualPct = Math.min(100 - minimo, Math.max(minimo, larguraAtualPct + passo));
    aplicarLarguraPct(larguraAtualPct);
    localStorage.setItem(CHAVE_LARGURA, String(larguraAtualPct));
  });
}

// --- Aba "Subs" do card de atividade ---
// Busca GET /api/subs só quando a aba é aberta (nada de polling) - e reusa a
// última resposta por CACHE_SUBS_MS antes de pedir de novo (o backend também
// guarda ~5 min, ver kakazim_panel/subs.py). Twitch: lista oficial da Helix,
// vencimento é ESTIMATIVA do kakazim-bot; Kick: vencimento oficial do webhook.
const CACHE_SUBS_MS = 5 * 60 * 1000;
let subsCache = null;
let subsCarregadoEm = 0;
let subsCarregando = false;

// Dias até vencer, curto: "19d" (data oficial, Kick) ou "~31d" (estimativa,
// Twitch). Já vencido = "0d"; sem data = "sem data". A data completa fica no
// tooltip. Cor: da plataforma no normal, amarela com <= 7 dias, vermelha
// com <= 3 (ver .sub-dias em style.css).
const DIAS_AVISO_SUB = 7;
const DIAS_URGENTE_SUB = 3;

function criarDiasSub(item) {
  const span = document.createElement('span');
  span.className = `item-tempo sub-dias ${item.plataforma}`;

  if (!item.expiraEm) {
    span.classList.add('sem-data');
    span.textContent = 'sem data';
    span.title = item.plataforma === 'twitch' ? 'A Twitch não informa a data de renovação.' : 'Sem data de vencimento.';
    return span;
  }

  const ms = new Date(item.expiraEm).getTime();
  const dias = Math.max(0, Math.ceil((ms - Date.now()) / 86400000));
  // Já vencido é "0d" seco, sem o til de estimativa.
  span.textContent = `${item.estimativa && dias > 0 ? '~' : ''}${dias}d`;
  if (dias <= DIAS_URGENTE_SUB) span.classList.add('urgente');
  else if (dias <= DIAS_AVISO_SUB) span.classList.add('aviso');

  const data = new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  span.title = item.estimativa ? `${data} (estimativa - a Twitch não informa a data)` : data;
  return span;
}

function criarItemSub(item) {
  const li = document.createElement('li');
  li.appendChild(iconeMini(item.plataforma));
  if (item.nome) {
    li.appendChild(criarNomeUsuario({ plataforma: item.plataforma, usuario: item.nome }));
  } else {
    // Sub da Kick sem perfil no Kakaverso - só o id, sem link de perfil.
    const semNome = document.createElement('span');
    semNome.className = 'item-usuario';
    semNome.textContent = `Kick #${item.kickUserId ?? '?'}`;
    li.appendChild(semNome);
  }

  if (item.gift) {
    const gift = document.createElement('span');
    gift.className = 'item-detalhe';
    gift.textContent = 'gift';
    li.appendChild(gift);
  }

  li.appendChild(criarDiasSub(item));
  return li;
}

function renderizarSubs(dados) {
  const lista = document.getElementById('lista-subs');
  lista.replaceChildren();
  for (const aviso of dados.avisos || []) {
    const li = document.createElement('li');
    li.className = 'item-vazio';
    li.textContent = `Aviso - ${aviso}`;
    lista.appendChild(li);
  }
  if (!dados.subs?.length) {
    const li = document.createElement('li');
    li.className = 'item-vazio';
    li.textContent = 'Nenhum sub ativo.';
    lista.appendChild(li);
    return;
  }
  for (const item of dados.subs) lista.appendChild(criarItemSub(item));
}

async function carregarSubs() {
  if (subsCarregando) return;
  if (subsCache && Date.now() - subsCarregadoEm < CACHE_SUBS_MS) {
    renderizarSubs(subsCache);
    return;
  }
  const lista = document.getElementById('lista-subs');
  if (!subsCache) lista.innerHTML = '<li class="item-vazio">Carregando subs...</li>';
  subsCarregando = true;
  try {
    const resposta = await fetch('/api/subs');
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    subsCache = await resposta.json();
    subsCarregadoEm = Date.now();
    renderizarSubs(subsCache);
  } catch (erro) {
    if (!subsCache) lista.innerHTML = `<li class="item-vazio">Falha ao carregar subs (${erro.message}).</li>`;
  } finally {
    subsCarregando = false;
  }
}

function configurarAbasFeed() {
  const abas = { atividade: document.getElementById('aba-atividade'), subs: document.getElementById('aba-subs') };
  const paineis = { atividade: document.getElementById('lista-atividades'), subs: document.getElementById('lista-subs') };

  function ativar(nome) {
    for (const chave of Object.keys(abas)) {
      const ativa = chave === nome;
      abas[chave].classList.toggle('ativa', ativa);
      abas[chave].setAttribute('aria-selected', String(ativa));
      paineis[chave].hidden = !ativa;
    }
    if (nome === 'subs') carregarSubs();
  }

  abas.atividade.addEventListener('click', () => ativar('atividade'));
  abas.subs.addEventListener('click', () => ativar('subs'));
}

document.getElementById('lista-atividades').addEventListener('scroll', aoRolarListaAtividades);
setInterval(atualizarTemposRelativos, INTERVALO_ATUALIZACAO_TEMPO_MS);
// Reavalia as bolinhas de sync mesmo sem chegar mensagem nova - é assim que
// o indicador "envelhece" pra amarelo/vermelho quando o backend trava.
setInterval(atualizarIndicadoresSync, INTERVALO_CHECK_SYNC_MS);
configurarEnvioChat();
configurarDivisoriaResizavel();
configurarAbasFeed();
conectar();

// Botão "Atualizar painel" (rodapé): baixa a versão nova do GitHub e copia por
// cima, sem mexer em data/ (ver kakazim_panel/atualizador.py).
document.getElementById('botao-atualizar-painel')?.addEventListener('click', async (evento) => {
  const botao = evento.currentTarget;
  const status = document.getElementById('atualizar-status');
  botao.disabled = true;
  status.textContent = 'Baixando...';
  try {
    const resposta = await fetch('/api/painel/atualizar', { method: 'POST' });
    const corpo = await resposta.json();
    status.textContent = corpo.mensagem || 'Pronto.';
  } catch (erro) {
    status.textContent = `Falhou: ${erro.message || erro}`;
  } finally {
    botao.disabled = false;
  }
});

// Engrenagem do topo: abre/fecha a janelinha de Configurações (checklist,
// automações, atualizar painel). Fecha no ✕, no Esc ou clicando fora.
(function configurarEngrenagem() {
  const botao = document.getElementById('botao-engrenagem');
  const popup = document.getElementById('config-popup');
  if (!botao || !popup) return;

  const abrir = (aberto) => {
    popup.hidden = !aberto;
    botao.setAttribute('aria-expanded', String(aberto));
  };

  botao.addEventListener('click', (evento) => {
    evento.stopPropagation();
    abrir(popup.hidden);
  });
  document.getElementById('config-fechar')?.addEventListener('click', () => abrir(false));
  document.addEventListener('click', (evento) => {
    if (!popup.hidden && !popup.contains(evento.target)) abrir(false);
  });
  document.addEventListener('keydown', (evento) => {
    if (evento.key === 'Escape') abrir(false);
  });
})();

// Engrenagem > "Microfone certo": lista as fontes de microfone do OBS. Com um
// escolhido, o checklist só fica verde se for ELE na cena que está no ar.
function atualizarMicrofones(dados) {
  const seletor = document.getElementById('microfone-escolhido');
  if (!seletor || !dados) return;
  const lista = [...(dados.lista || [])];
  if (dados.escolhido && !lista.includes(dados.escolhido)) lista.push(dados.escolhido);
  seletor.innerHTML = '';
  const automatico = document.createElement('option');
  automatico.value = '';
  automatico.textContent = 'Qualquer um (automático)';
  seletor.appendChild(automatico);
  for (const nome of lista) {
    const opcao = document.createElement('option');
    opcao.value = nome;
    opcao.textContent = nome;
    seletor.appendChild(opcao);
  }
  seletor.value = dados.escolhido || '';
}

document.getElementById('microfone-escolhido')?.addEventListener('change', async (evento) => {
  const resposta = await fetch('/api/checklist/microfone', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nome: evento.target.value }),
  });
  if (!resposta.ok) {
    const corpo = await resposta.json().catch(() => ({}));
    alert(corpo.erro || 'Não consegui salvar o microfone.');
  }
});
