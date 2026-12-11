/**
 * GAOCG App - Gerador de Relatórios.
 *
 * Um modal só (sessão 2026-12-01, pedido do usuário: os modais do Dashboard e
 * das telas eram muito diferentes) com os mesmos passos em todo lugar:
 * fonte -> período e filtros -> colunas -> agrupamento -> formato, e uma
 * PRÉVIA AO VIVO ao lado que muda a cada opção marcada.
 *
 * - Dashboard (`abrir`): escolhe a fonte; filtros começam vazios.
 * - Telas SOF/NE/Recibos/Unidades (`abrirParaTela`): a fonte vem fixa e os
 *   filtros vêm preenchidos com os da tela, mas podem ser alterados no modal
 *   (a tela não muda).
 *
 * Prévia: busca os dados (gerarRelatorio com TODAS as colunas, sem agrupar)
 * só quando a fonte ou os filtros mudam, com cache por fonte+filtros. Colunas,
 * agrupamento, gráfico e formato são aplicados no navegador sobre esses dados
 * - a mesma montagem de tabela da saída final (tabelaRelatorioHtml_), só que
 * com poucas linhas; contagem e totais consideram todos os registros.
 *
 * Saídas: Visualizar/PDF (janela de impressão), CSV e Google Sheets
 * (backend). Modelos são compartilhados (todos veem todos).
 */

const TelaRelatorios = (function () {
  // Passo 2 tem os MESMOS filtros de cada página, na mesma ordem (pedido do
  // usuário, 2026-12-01), menos a busca livre - que, se vier da tela, entra
  // como etiqueta removível (EXTRAS_). O backend aplica todos eles em cada
  // fonte (montarLinhas* em gaocg-supabase/.../_shared/relatorios.ts).
  const FILTROS_POR_FONTE_ = {
    recibos: ['competencia', 'ano', 'unidade', 'oss', 'tipo_unidade', 'objeto', 'fonte', 'dea', 'status'],
    notasEmpenho: ['competencia', 'ano', 'unidade', 'oss', 'tipo_unidade', 'objeto', 'fonte', 'dea', 'saldoBaixo'],
    sof: ['ano', 'unidade', 'oss', 'tipo_unidade', 'tipo_sof', 'objeto', 'fonte', 'dea', 'semNe'],
    unidades: ['unidade', 'tipo_unidade', 'oss', 'somenteAtivas']
  };
  // tipo 'multi' = filtro de múltipla escolha; 'check' = caixinha. `chave` é o
  // nome do parâmetro mandado ao backend (o mesmo de filtrosAtuais() das telas).
  const FILTRO_DEF_ = {
    competencia: { tipo: 'multi', rotulo: 'Competência', chave: 'competencia', opcoes: () => UI.listaCompetencias() },
    ano: { tipo: 'multi', rotulo: 'Ano', chave: 'ano', opcoes: () => UI.listaAnos() },
    unidade: { tipo: 'multi', rotulo: 'Unidade', chave: 'unidade_id', opcoes: f => (f === 'unidades' ? state.opcoes.todasUnidades : state.opcoes.unidades) },
    oss: { tipo: 'multi', rotulo: 'OSS', chave: 'oss', opcoes: () => state.opcoes.oss },
    tipo_unidade: { tipo: 'multi', rotulo: 'Tipo de unidade', chave: 'tipo_unidade', opcoes: () => state.opcoes.tipoUnidade },
    tipo_sof: { tipo: 'multi', rotulo: 'Tipo de SOF', chave: 'tipo', opcoes: () => OPCOES_SOF_TIPO_ },
    objeto: { tipo: 'multi', rotulo: 'Objeto', chave: 'objeto', opcoes: () => state.opcoes.objeto },
    fonte: { tipo: 'multi', rotulo: 'Fonte', chave: 'fonte', opcoes: () => OPCOES_FONTE_ },
    dea: { tipo: 'multi', rotulo: 'DEA', chave: 'dea', opcoes: () => ['SIM', 'NÃO'] },
    status: { tipo: 'multi', rotulo: 'Status', chave: 'status', opcoes: () => state.opcoes.status },
    saldoBaixo: { tipo: 'check', rotulo: 'Somente saldo abaixo da parcela', chave: 'saldoBaixo', padrao: false },
    semNe: { tipo: 'check', rotulo: 'Sem NE emitida', chave: 'semNe', padrao: false },
    somenteAtivas: { tipo: 'check', rotulo: 'Somente ativas', chave: 'somenteAtivas', padrao: true }
  };
  // Filtros sem campo no modal: a busca livre da tela e o período de/até de
  // modelos salvos antes de 2026-12-01 (o backend de Recibos ainda aplica).
  const EXTRAS_POR_FONTE_ = {
    recibos: ['busca', 'competenciaInicio', 'competenciaFim'],
    notasEmpenho: ['busca'],
    sof: ['busca'],
    unidades: ['busca']
  };
  const ROTULO_EXTRA_ = { busca: 'Busca', competenciaInicio: 'Competência a partir de', competenciaFim: 'Competência até' };
  const DESCRICAO_FONTE_ = {
    recibos: 'Uma linha por recibo.',
    notasEmpenho: 'Uma linha por Nota de Empenho agrupada (original + reforços), como nos cards.',
    sof: 'Uma linha por SOF.',
    unidades: 'Uma linha por unidade.'
  };
  const ROTULO_DIMENSAO_ = { oss: 'OSS', unidade: 'Unidade', fonte: 'Fonte' };
  const OPCOES_FONTE_ = ['TESOURO', 'SUS', 'Outra'];
  // Mesmas opções de OPCOES_SOF_TIPO (js/sof.js).
  const OPCOES_SOF_TIPO_ = ['Emenda Parlamentar Federal/Estadual', 'Investimento', 'Pagamentos Regulares'];
  const FORMATOS_ = [
    { valor: 'tela', rotulo: 'Visualizar na tela', icone: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>' },
    { valor: 'pdf', rotulo: 'PDF (impressão)', icone: '<path d="M6 9V2h12v7"/><rect x="2" y="9" width="20" height="8" rx="2"/><path d="M6 14h12v8H6z"/>' },
    { valor: 'csv', rotulo: 'Excel / CSV', icone: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>' },
    { valor: 'sheets', rotulo: 'Google Sheets', icone: '<path d="M17.5 19a4.5 4.5 0 1 0-1.4-8.8A6 6 0 0 0 4.3 12.5 3.5 3.5 0 0 0 6.5 19z"/>' }
  ];
  const AMOSTRA_ = { maxLinhas: 10, maxGrupos: 4, linhasPorGrupo: 3 };

  const state = { catalogo: {}, opcoes: { oss: [], unidades: [], status: [] }, modelos: [] };
  let carregado = false;
  // Estado do modal aberto agora (um por vez - UI.abrirModal substitui o anterior).
  let ctx = null;

  async function carregarBase_() {
    if (carregado) return;
    const [cat, unidades, todasUnidades, oss, objeto, status, modelos] = await Promise.all([
      Api.chamar('obterCatalogoRelatorios', {}, { cache: true }),
      Api.chamar('listarUnidades', { somenteAtivas: true, pageSize: 100000 }, { cache: true }),
      // A tela de Unidades lista também as inativas no filtro de Unidade.
      Api.chamar('listarUnidades', { somenteAtivas: false, pageSize: 100000 }, { cache: true }),
      TelaListas.obterOpcoes('OSS'),
      TelaListas.obterOpcoes('OBJETO'),
      TelaListas.obterOpcoes('STATUS_RECIBO'),
      Api.chamar('listarModelosRelatorio')
    ]);
    cat.fontes.forEach(f => { state.catalogo[f.fonte] = f; });
    state.opcoes.unidades = (unidades.items || []).map(u => ({ valor: u.id, rotulo: u.nome }));
    state.opcoes.todasUnidades = (todasUnidades.items || []).map(u => ({ valor: u.id, rotulo: u.nome }));
    // Tipo de unidade: deriva dos valores realmente cadastrados (mesmo
    // princípio de SOF/NE/Recibos), em vez de uma lista fixa à parte.
    state.opcoes.tipoUnidade = Array.from(new Set((todasUnidades.items || []).map(u => u.tipo).filter(Boolean))).sort();
    state.opcoes.oss = (oss || []).map(o => o.valor);
    state.opcoes.objeto = (objeto || []).map(o => o.valor);
    state.opcoes.status = (status || []).map(o => o.valor);
    state.modelos = modelos || [];
    state.fontesOrdem = cat.fontes.map(f => f.fonte);
    carregado = true;
  }

  /** Assistente do Dashboard: escolhe a fonte, filtros começam vazios. */
  function abrir() {
    return abrirModal_({});
  }

  /**
   * Botão "Gerar Relatório" das telas (SOF, NE, Recibos, Unidades). Mesmo
   * modal do Dashboard, com a fonte fixa e os filtros vindos da tela.
   *
   * opcoes:
   *   fonte          - chave do catálogo ('recibos' | 'notasEmpenho' | 'unidades' | 'sof')
   *   obterFiltros   - função que devolve os filtros aplicados na tela
   *   colunasOcultas - (opcional) keys que não fazem sentido nesta tela
   *   (titulo e ajuda, que as telas ainda mandam, não são mais usados: o
   *   título é o mesmo em todo lugar e a explicação vem de DESCRICAO_FONTE_.)
   *
   * O relatório roda a fonte inteira no backend com esses filtros, não só a
   * página visível - a paginação é da tela, não do relatório.
   */
  function abrirParaTela(opcoes) {
    let filtros = {};
    try { filtros = opcoes.obterFiltros ? (opcoes.obterFiltros() || {}) : {}; } catch (e) { filtros = {}; }
    return abrirModal_({ fonteFixa: opcoes.fonte, filtrosIniciais: filtros, colunasOcultas: opcoes.colunasOcultas || [] });
  }

  async function abrirModal_(op) {
    try {
      await carregarBase_();
    } catch (e) {
      UI.toast('Não foi possível carregar o gerador de relatórios. ' + (e.message || ''), 'erro');
      return;
    }
    if (op.fonteFixa && !state.catalogo[op.fonteFixa]) { UI.toast('Fonte de relatório não encontrada.', 'erro'); return; }

    ctx = { op, extras: {}, cache: {}, seq: 0, timer: null, dados: null, chaveDados: '', carregando: false, erro: '' };
    const fontes = op.fonteFixa ? [op.fonteFixa] : state.fontesOrdem;
    const fonteInicial = fontes[0];

    const corpo = `
      <div class="rel-wizard" id="relWizard">
        <div class="rel-modelos">
          <label for="relModeloSel">Modelo salvo</label>
          <select id="relModeloSel" class="rel-input">${opcoesModelosHtml_()}</select>
          <button type="button" class="botao" id="btnRelExcluirModelo">Excluir modelo</button>
        </div>

        <div class="rel-layout">
          <div class="rel-config">
            <section class="rel-secao">
              <h4 class="rel-secao-titulo"><span class="rel-passo">1</span> Fonte de dados</h4>
              <div class="rel-escolhas" role="radiogroup" aria-label="Fonte de dados">
                ${fontes.map(fk => `
                  <label class="rel-escolha">
                    <input type="radio" name="relFonte" value="${UI.escaparHtml(fk)}" ${fk === fonteInicial ? 'checked' : ''} />
                    <span>${UI.escaparHtml(state.catalogo[fk].rotulo)}</span>
                  </label>`).join('')}
                ${op.fonteFixa ? '<span class="rel-hint">fonte desta tela</span>' : ''}
              </div>
              <p class="rel-hint" id="relFonteDescricao"></p>
            </section>

            <section class="rel-secao">
              <h4 class="rel-secao-titulo"><span class="rel-passo">2</span> Período e filtros</h4>
              ${op.fonteFixa ? '<p class="rel-origem">Preenchidos com os filtros da tela. Pode alterar aqui; a tela continua como está.</p>' : ''}
              <div id="relFiltros" class="rel-filtros"></div>
              <div id="relExtras" class="rel-extras"></div>
            </section>

            <section class="rel-secao">
              <div class="rel-secao-cab">
                <h4 class="rel-secao-titulo"><span class="rel-passo">3</span> Colunas <span class="rel-hint" id="relColContagem"></span></h4>
                <div class="rel-linha">
                  <button type="button" class="botao rel-botao-mini" id="btnRelColTodas">Todas</button>
                  <button type="button" class="botao rel-botao-mini" id="btnRelColNenhuma">Nenhuma</button>
                </div>
              </div>
              <div id="relColunas" class="rel-colunas"></div>
              <p class="rel-hint">Arraste uma coluna (aqui ou no cabeçalho da prévia) para mudar a ordem. As colunas de valor (R$) recebem subtotal e total geral.</p>
            </section>

            <section class="rel-secao">
              <h4 class="rel-secao-titulo"><span class="rel-passo">4</span> Agrupar e totais</h4>
              <div class="rel-linha">
                <select id="relAgrupar" class="rel-input" aria-label="Agrupar por"></select>
                <label class="rotulo-checkbox" id="relGraficoRotulo"><input type="checkbox" id="relIncluirGrafico" /> Incluir gráfico por grupo</label>
              </div>
            </section>

            <section class="rel-secao">
              <h4 class="rel-secao-titulo"><span class="rel-passo">5</span> Formato de saída</h4>
              <div class="rel-escolhas rel-formatos" role="radiogroup" aria-label="Formato de saída">
                ${FORMATOS_.map((f, i) => `
                  <label class="rel-escolha rel-formato">
                    <input type="radio" name="relFormato" value="${f.valor}" ${i === 0 ? 'checked' : ''} />
                    <span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${f.icone}</svg>${UI.escaparHtml(f.rotulo)}</span>
                  </label>`).join('')}
              </div>
            </section>

            <section class="rel-secao rel-salvar">
              <label for="relNomeModelo">Salvar estas escolhas como modelo</label>
              <div class="rel-linha">
                <input type="text" id="relNomeModelo" class="rel-input" placeholder="Ex.: Recibos pagos por OSS" />
                <button type="button" class="botao" id="btnRelSalvarModelo">Salvar modelo</button>
              </div>
            </section>
          </div>

          <aside class="rel-previa" aria-live="polite">
            <div class="rel-previa-cab">
              <strong>Prévia ao vivo</strong>
              <span class="rel-previa-status" id="relPreviaStatus"></span>
            </div>
            <div class="rel-chips" id="relPreviaResumo"></div>
            <div class="rel-previa-corpo" id="relPreviaCorpo"></div>
            <p class="rel-hint">Amostra com as primeiras linhas. Contagem e totais consideram todos os registros.</p>
          </aside>
        </div>
      </div>`;

    const rodape = `<span class="rel-resumo" id="relResumo"></span><button class="botao" id="btnRelFechar">Fechar</button><button class="botao primario" id="btnRelGerar">Gerar relatório</button>`;
    UI.abrirModal('Gerar relatório', corpo, rodape, { grande: true });
    const wizard = document.getElementById('relWizard');
    const modalEl = wizard.closest('.modal');
    if (modalEl) modalEl.classList.add('rel-modal');

    wizard.addEventListener('change', aoMudarCampo_);
    document.getElementById('relExtras').addEventListener('click', e => {
      const b = e.target.closest('button[data-extra]');
      if (!b) return;
      delete ctx.extras[b.dataset.extra];
      renderExtras_();
      agendarDados_();
    });
    ligarArrasteColunas_();
    document.getElementById('btnRelColTodas').addEventListener('click', () => marcarColunas_(true));
    document.getElementById('btnRelColNenhuma').addEventListener('click', () => marcarColunas_(false));
    document.getElementById('btnRelGerar').addEventListener('click', gerar_);
    document.getElementById('btnRelFechar').addEventListener('click', UI.fecharModal);
    document.getElementById('btnRelSalvarModelo').addEventListener('click', salvarModelo_);
    document.getElementById('btnRelExcluirModelo').addEventListener('click', excluirModeloSelecionado_);

    montarFonte_(fonteInicial);
    if (op.filtrosIniciais) aplicarFiltros_(op.filtrosIniciais, fonteInicial);
    renderPrevia_();
    agendarDados_(0);
  }

  function opcoesModelosHtml_() {
    const fonteFixa = ctx && ctx.op.fonteFixa;
    const lista = state.modelos.filter(m => !fonteFixa || (m.config && m.config.fonte === fonteFixa));
    return '<option value="">— novo relatório —</option>' +
      lista.map(m => `<option value="${UI.escaparHtml(m.id)}">${UI.escaparHtml(m.nome)}</option>`).join('');
  }

  // ----- montagem dos passos -----

  function fonteAtual_() {
    const r = document.querySelector('input[name=relFonte]:checked');
    return r ? r.value : '';
  }

  /** Reconstrói filtros, colunas e agrupamento para a fonte escolhida. */
  function montarFonte_(fonte) {
    ctx.extras = {};
    document.getElementById('relFonteDescricao').textContent = DESCRICAO_FONTE_[fonte] || '';
    montarFiltros_(fonte);
    renderExtras_();
    montarColunas_(fonte);
    montarAgrupar_(fonte);
  }

  function idFiltro_(k) { return 'relF_' + k; }

  function montarFiltros_(fonte) {
    const disp = FILTROS_POR_FONTE_[fonte] || [];
    // Caixinhas ficam no fim, depois dos filtros de lista (como nas páginas).
    const multis = disp.filter(k => FILTRO_DEF_[k].tipo === 'multi');
    const checks = disp.filter(k => FILTRO_DEF_[k].tipo === 'check');
    let html = multis.map(k =>
      `<div class="campo"><label style="width:100%">${UI.escaparHtml(FILTRO_DEF_[k].rotulo)}</label><div id="${idFiltro_(k)}"></div></div>`).join('');
    if (checks.length) {
      html += `<div class="rel-filtros-checks">${checks.map(k =>
        `<label class="rotulo-checkbox"><input type="checkbox" class="rel-filtro-check" id="${idFiltro_(k)}" ${FILTRO_DEF_[k].padrao ? 'checked' : ''} /> ${UI.escaparHtml(FILTRO_DEF_[k].rotulo)}</label>`).join('')}</div>`;
    }
    document.getElementById('relFiltros').innerHTML = html;
    const aoMudar = () => agendarDados_();
    multis.forEach(k => UI.criarFiltroMultiplo(idFiltro_(k), FILTRO_DEF_[k].opcoes(fonte) || [], aoMudar));
  }

  function renderExtras_() {
    const el = document.getElementById('relExtras');
    const chaves = Object.keys(ctx.extras);
    el.innerHTML = chaves.length
      ? '<span class="rel-hint">Também vindos da tela:</span>' + chaves.map(k => `
          <span class="rel-chip rel-chip-filtro">${UI.escaparHtml(textoExtra_(k, ctx.extras[k]))}
            <button type="button" data-extra="${UI.escaparHtml(k)}" aria-label="Remover filtro ${UI.escaparHtml(ROTULO_EXTRA_[k] || k)}">×</button>
          </span>`).join('')
      : '';
  }

  function textoExtra_(k, v) {
    if (v === true) return ROTULO_EXTRA_[k] || k;
    if (Array.isArray(v)) return (ROTULO_EXTRA_[k] || k) + ': ' + (v.length > 3 ? v.slice(0, 3).join(', ') + ' +' + (v.length - 3) : v.join(', '));
    return (ROTULO_EXTRA_[k] || k) + ': "' + v + '"';
  }

  function colunasVisiveis_(fonte) {
    const ocultas = (ctx.op.fonteFixa === fonte && ctx.op.colunasOcultas) || [];
    return state.catalogo[fonte].colunas.filter(c => ocultas.indexOf(c.key) === -1);
  }

  function montarColunas_(fonte) {
    document.getElementById('relColunas').innerHTML = colunasVisiveis_(fonte).map(c =>
      `<label class="rotulo-checkbox rel-col-item" draggable="true" data-col="${UI.escaparHtml(c.key)}" title="Arraste para mudar a ordem"><span class="rel-col-alca" aria-hidden="true">⠿</span><input type="checkbox" class="rel-col" id="relCol_${UI.escaparHtml(c.key)}" value="${UI.escaparHtml(c.key)}" checked /> ${UI.escaparHtml(c.rotulo)}${c.tipo === 'moeda' ? ' <span class="rel-col-tipo">R$</span>' : ''}</label>`
    ).join('');
  }

  // ----- ordem das colunas (pedido do usuário, 2026-12-11) -----
  // A ordem é a dos itens em #relColunas: lerConfigAtual_ lê as marcadas nessa
  // ordem, e o backend devolve as colunas na ordem recebida (tela/PDF/CSV/
  // Sheets e modelos salvos seguem junto). Arrastar na lista ou no cabeçalho
  // da prévia só move o item da lista e redesenha a prévia.

  /** Move a coluna `chave` para antes (ou depois) da coluna `alvo` na lista. */
  function moverColuna_(chave, alvo, depois) {
    if (!chave || !alvo || chave === alvo) return;
    const lista = document.getElementById('relColunas');
    const item = lista.querySelector(`.rel-col-item[data-col="${CSS.escape(chave)}"]`);
    const ref = lista.querySelector(`.rel-col-item[data-col="${CSS.escape(alvo)}"]`);
    if (!item || !ref) return;
    lista.insertBefore(item, depois ? ref.nextSibling : ref);
    renderPrevia_();
  }

  /** Coloca os itens da lista na ordem de `chaves` (as que não estão nela vão para o fim). */
  function ordenarColunas_(chaves) {
    const lista = document.getElementById('relColunas');
    (chaves || []).slice().reverse().forEach(k => {
      const item = lista.querySelector(`.rel-col-item[data-col="${CSS.escape(k)}"]`);
      if (item) lista.insertBefore(item, lista.firstChild);
    });
  }

  /**
   * Arrastar e soltar nativo (HTML5) nos dois lugares. Os ouvintes ficam no
   * wizard (delegação), porque a lista e a prévia são redesenhadas a toda hora.
   * Itens da lista: antes/depois pela metade horizontal (a lista é uma grade);
   * cabeçalho da prévia: idem.
   */
  function ligarArrasteColunas_() {
    const wizard = document.getElementById('relWizard');
    let arrastando = '';
    const alvoDe = e => e.target.closest && e.target.closest('#relColunas .rel-col-item, #relPreviaCorpo th[data-col]');
    const depoisDe = (e, el) => { const r = el.getBoundingClientRect(); return e.clientX > r.left + r.width / 2; };
    const limparMarcas = () => wizard.querySelectorAll('.rel-col-solta-antes, .rel-col-solta-depois, .rel-col-arrastando')
      .forEach(el => el.classList.remove('rel-col-solta-antes', 'rel-col-solta-depois', 'rel-col-arrastando'));
    wizard.addEventListener('dragstart', e => {
      const el = alvoDe(e);
      if (!el) return;
      arrastando = el.dataset.col;
      el.classList.add('rel-col-arrastando');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', arrastando); } catch (err) { /* só o Firefox exige */ }
    });
    wizard.addEventListener('dragover', e => {
      const el = alvoDe(e);
      if (!arrastando || !el) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      wizard.querySelectorAll('.rel-col-solta-antes, .rel-col-solta-depois').forEach(x => x.classList.remove('rel-col-solta-antes', 'rel-col-solta-depois'));
      if (el.dataset.col !== arrastando) el.classList.add(depoisDe(e, el) ? 'rel-col-solta-depois' : 'rel-col-solta-antes');
    });
    wizard.addEventListener('drop', e => {
      const el = alvoDe(e);
      if (!arrastando || !el) return;
      e.preventDefault();
      const chave = arrastando;
      arrastando = '';
      limparMarcas();
      moverColuna_(chave, el.dataset.col, depoisDe(e, el));
    });
    wizard.addEventListener('dragend', () => { arrastando = ''; limparMarcas(); });
  }

  function marcarColunas_(marcar) {
    document.querySelectorAll('#relColunas input.rel-col').forEach(cb => { cb.checked = marcar; });
    renderPrevia_();
  }

  /**
   * Só oferece agrupar por uma dimensão que exista como coluna na fonte
   * (Unidades não tem "unidade"/"fonte", então só "Por OSS"). Usa a lista
   * completa: o backend agrupa sobre a linha bruta, antes de projetar, então
   * dá pra agrupar por um campo que não vai ser exibido. As 3 dimensões têm o
   * mesmo nome da coluna - espelho de CAMPO_GRUPO em _shared/relatorios.ts.
   */
  function montarAgrupar_(fonte) {
    const sel = document.getElementById('relAgrupar');
    const anterior = sel.value;
    const dims = Object.keys(ROTULO_DIMENSAO_).filter(d => state.catalogo[fonte].colunas.some(c => c.key === d));
    sel.innerHTML = '<option value="">Sem agrupamento</option>' +
      dims.map(d => `<option value="${d}">Por ${UI.escaparHtml(ROTULO_DIMENSAO_[d])}</option>`).join('');
    sel.value = dims.indexOf(anterior) !== -1 ? anterior : '';
  }

  // ----- leitura e aplicação das escolhas -----

  function valId_(id) { const el = document.getElementById(id); return el ? el.value : ''; }

  function lerFiltros_(fonte) {
    const filtros = {};
    (FILTROS_POR_FONTE_[fonte] || []).forEach(k => {
      const def = FILTRO_DEF_[k];
      filtros[def.chave] = def.tipo === 'multi'
        ? UI.valoresFiltroMultiplo(idFiltro_(k))
        : !!(document.getElementById(idFiltro_(k)) || {}).checked;
    });
    Object.keys(ctx.extras).forEach(k => { filtros[k] = ctx.extras[k]; });
    return filtros;
  }

  function lerConfigAtual_() {
    const fonte = fonteAtual_();
    // Na ordem em que estão na lista (o usuário pode arrastar para reordenar).
    const visiveis = colunasVisiveis_(fonte).map(c => c.key);
    const colunas = Array.from(document.querySelectorAll('#relColunas input.rel-col'))
      .filter(el => el.checked && visiveis.indexOf(el.value) !== -1).map(el => el.value);
    const radioFmt = document.querySelector('input[name=relFormato]:checked');
    return {
      fonte, filtros: lerFiltros_(fonte), colunas,
      agruparPor: valId_('relAgrupar'),
      incluirGrafico: document.getElementById('relIncluirGrafico').checked,
      formato: radioFmt ? radioFmt.value : 'tela'
    };
  }

  function vazio_(v) { return v == null || v === '' || v === false || (Array.isArray(v) && !v.length); }

  /** Põe nos campos os filtros de uma tela ou de um modelo salvo. */
  function aplicarFiltros_(f, fonte) {
    f = f || {};
    (FILTROS_POR_FONTE_[fonte] || []).forEach(k => {
      const def = FILTRO_DEF_[k];
      let v = f[def.chave];
      // A tela de Unidades chama o tipo de "tipo"; o relatório, de "tipo_unidade" (o backend aceita os dois).
      // Na SOF, "tipo" é o Tipo de SOF (filtro tipo_sof), não o da unidade.
      if (k === 'tipo_unidade' && fonte === 'unidades' && vazio_(v)) v = f.tipo;
      if (def.tipo === 'multi') UI.definirValoresFiltroMultiplo(idFiltro_(k), Array.isArray(v) ? v : (vazio_(v) ? [] : [v]));
      else document.getElementById(idFiltro_(k)).checked = v === undefined ? !!def.padrao : !!v;
    });
    ctx.extras = {};
    (EXTRAS_POR_FONTE_[fonte] || []).forEach(k => {
      let v = f[k];
      if (typeof v === 'string') v = v.trim();
      if (!vazio_(v)) ctx.extras[k] = v;
    });
    renderExtras_();
  }

  function aplicarConfig_(config) {
    if (!config || !config.fonte || !state.catalogo[config.fonte]) return false;
    if (ctx.op.fonteFixa && config.fonte !== ctx.op.fonteFixa) return false;
    const radio = document.querySelector('input[name=relFonte][value="' + config.fonte + '"]');
    if (!radio) return false;
    radio.checked = true;
    montarFonte_(config.fonte);
    ordenarColunas_(config.colunas);
    colunasVisiveis_(config.fonte).forEach(c => {
      const el = document.getElementById('relCol_' + c.key);
      if (el) el.checked = !config.colunas || config.colunas.indexOf(c.key) !== -1;
    });
    aplicarFiltros_(config.filtros, config.fonte);
    const sel = document.getElementById('relAgrupar');
    sel.value = config.agruparPor || '';
    if (sel.value !== (config.agruparPor || '')) sel.value = '';
    document.getElementById('relIncluirGrafico').checked = !!config.incluirGrafico;
    const fmt = document.querySelector('input[name=relFormato][value="' + (config.formato || 'tela') + '"]');
    if (fmt) fmt.checked = true;
    renderPrevia_();
    agendarDados_(0);
    return true;
  }

  /** Um único ouvinte de "change" no modal decide o que precisa refazer. */
  function aoMudarCampo_(e) {
    const t = e.target;
    if (!t || t.closest('.filtro-multiplo')) return; // esses avisam por conta própria (aoMudar)
    if (t.name === 'relFonte') { montarFonte_(t.value); renderPrevia_(); agendarDados_(0); return; }
    if (t.id === 'relModeloSel') { carregarModeloSelecionado_(); return; }
    if (t.classList.contains('rel-filtro-check')) { agendarDados_(); return; }
    renderPrevia_(); // colunas, agrupamento, gráfico, formato: só redesenha
  }

  // ----- prévia ao vivo -----

  function agendarDados_(atraso) {
    if (!ctx) return;
    clearTimeout(ctx.timer);
    ctx.carregando = true;
    ctx.erro = '';
    renderStatus_();
    ctx.timer = setTimeout(carregarDados_, atraso == null ? 400 : atraso);
  }

  async function carregarDados_() {
    if (!ctx || !document.getElementById('relWizard')) return;
    const fonte = fonteAtual_();
    const filtros = lerFiltros_(fonte);
    const chave = fonte + '|' + JSON.stringify(filtros);
    const meu = ++ctx.seq;
    const contexto = ctx;
    try {
      let dados = contexto.cache[chave];
      if (!dados) {
        // Sem colunas = todas; sem agrupar - a prévia projeta e agrupa no navegador.
        dados = await Api.chamar('gerarRelatorio', { fonte, filtros, colunas: [], agruparPor: '' }, { semSpinner: true });
        contexto.cache[chave] = dados;
      }
      if (contexto !== ctx || meu !== ctx.seq) return; // resposta velha ou modal trocado
      ctx.dados = dados;
      ctx.chaveDados = chave;
      ctx.carregando = false;
      renderPrevia_();
    } catch (e) {
      if (contexto !== ctx || meu !== ctx.seq) return;
      ctx.carregando = false;
      ctx.erro = 'Não foi possível carregar a prévia. ' + (e.message || '');
      renderPrevia_();
    }
  }

  function renderStatus_() {
    const el = document.getElementById('relPreviaStatus');
    if (!el) return;
    if (ctx.carregando) { el.className = 'rel-previa-status carregando'; el.textContent = 'Atualizando…'; }
    else if (ctx.erro) { el.className = 'rel-previa-status erro'; el.textContent = 'Erro'; }
    else { el.className = 'rel-previa-status ok'; el.textContent = 'Atualizada'; }
  }

  function grupoDaLinha_(dim) {
    return r => (r[dim] === '' || r[dim] == null) ? '(sem)' : String(r[dim]);
  }

  function renderPrevia_() {
    if (!ctx || !document.getElementById('relPreviaCorpo')) return;
    const config = lerConfigAtual_();
    const fonte = config.fonte;
    const cols = config.colunas.map(k => state.catalogo[fonte].colunas.find(c => c.key === k)).filter(Boolean);
    const totalCols = colunasVisiveis_(fonte).length;
    const temMoeda = cols.some(c => c.tipo === 'moeda');

    document.getElementById('relColContagem').textContent = `(${cols.length} de ${totalCols} marcadas)`;
    const rotGraf = document.getElementById('relGraficoRotulo');
    rotGraf.classList.toggle('rel-desativado', !config.agruparPor || !temMoeda);
    rotGraf.title = !config.agruparPor ? 'Escolha um agrupamento para incluir o gráfico.' : (!temMoeda ? 'Marque uma coluna de valor (R$) para o gráfico.' : '');
    document.getElementById('relResumo').textContent = resumoTexto_(config);
    renderStatus_();

    const corpo = document.getElementById('relPreviaCorpo');
    const resumo = document.getElementById('relPreviaResumo');
    const dadosValidos = ctx.dados && ctx.dados.fonte === fonte;
    const formato = (FORMATOS_.find(f => f.valor === config.formato) || FORMATOS_[0]).rotulo;

    if (ctx.erro && !dadosValidos) { resumo.innerHTML = ''; corpo.innerHTML = `<p class="rel-previa-msg erro">${UI.escaparHtml(ctx.erro)}</p>`; return; }
    if (!dadosValidos) { resumo.innerHTML = ''; corpo.innerHTML = '<p class="rel-previa-msg">Carregando dados…</p>'; return; }
    corpo.classList.toggle('desatualizada', !!ctx.carregando);

    const linhas = ctx.dados.linhas || [];
    const grupoDe = config.agruparPor ? grupoDaLinha_(config.agruparPor) : null;
    const nGrupos = grupoDe ? new Set(linhas.map(grupoDe)).size : 0;
    const chips = [
      `${linhas.length} registro(s)`,
      `${cols.length} coluna(s)`,
      grupoDe ? `${nGrupos} grupo(s) por ${ROTULO_DIMENSAO_[config.agruparPor]}` : 'Sem agrupamento',
      formato
    ];
    resumo.innerHTML = chips.map(c => `<span class="rel-chip">${UI.escaparHtml(c)}</span>`).join('');

    if (!cols.length) { corpo.innerHTML = '<p class="rel-previa-msg">Marque ao menos uma coluna para ver a prévia.</p>'; return; }
    if (!linhas.length) { corpo.innerHTML = '<p class="rel-previa-msg">Nenhum registro para os filtros escolhidos.</p>'; return; }

    const moedaCol = cols.find(c => c.tipo === 'moeda');
    let html = '';
    if (config.incluirGrafico && grupoDe && moedaCol) html += graficoRelatorioHtml_(linhas, grupoDe, moedaCol, config.agruparPor, 6);
    html += `<div class="rel-previa-tabela">${tabelaRelatorioHtml_(linhas, cols, grupoDe, AMOSTRA_, { arrastavel: true })}</div>`;
    corpo.innerHTML = html;
  }

  function resumoTexto_(config) {
    const partes = [state.catalogo[config.fonte].rotulo];
    const periodo = periodoTexto_(config);
    if (periodo) partes.push(periodo);
    // O que já aparece no período (competência/ano) não conta de novo como filtro.
    const noPeriodo = periodo ? ['competenciaInicio', 'competenciaFim', 'competencia', 'ano'] : [];
    const n = Object.keys(config.filtros).filter(k => noPeriodo.indexOf(k) === -1 && !vazio_(config.filtros[k])).length;
    partes.push(n ? n + (n === 1 ? ' filtro' : ' filtros') : 'sem filtros');
    partes.push(config.agruparPor ? 'por ' + ROTULO_DIMENSAO_[config.agruparPor] : 'sem agrupamento');
    partes.push((FORMATOS_.find(f => f.valor === config.formato) || FORMATOS_[0]).rotulo);
    return 'Vai gerar: ' + partes.join(' · ');
  }

  // ----- geração -----

  async function gerar_() {
    const botao = document.getElementById('btnRelGerar');
    botao.disabled = true;
    try {
      await gerarComConfig(lerConfigAtual_());
    } finally {
      botao.disabled = false;
    }
  }

  /**
   * Gera a partir de uma config pronta: { fonte, filtros, colunas, agruparPor,
   * incluirGrafico, formato }. Devolve true só quando gerou de fato. O modal
   * continua aberto depois de gerar, para dar para gerar em outro formato sem
   * refazer as escolhas.
   */
  async function gerarComConfig(config) {
    if (!config.colunas.length) { UI.toast('Selecione ao menos uma coluna.', 'erro'); return false; }
    try {
      if (config.formato === 'sheets') {
        const resp = await Api.chamar('gerarRelatorioSheets', paramsBackend_(config));
        window.open(resp.url, '_blank');
        UI.toast('Planilha gerada no Google Sheets.', 'sucesso');
        return true;
      }
      const dados = await Api.chamar('gerarRelatorio', paramsBackend_(config));
      if (config.formato === 'csv') { baixarCsv_(dados, config); return true; }
      abrirJanelaImpressao_(relatorioParaHtml_(dados, config), config.formato === 'pdf');
      return true;
    } catch (e) {
      UI.toast('Falha ao gerar relatório. ' + (e.message || ''), 'erro');
      return false;
    }
  }

  function paramsBackend_(config) {
    return { fonte: config.fonte, filtros: config.filtros, colunas: config.colunas, agruparPor: config.agruparPor };
  }

  // ----- modelos -----
  async function salvarModelo_() {
    const nome = (document.getElementById('relNomeModelo').value || '').trim();
    if (!nome) { UI.toast('Informe um nome para o modelo.', 'erro'); return; }
    try {
      await Api.chamar('salvarModeloRelatorio', { data: { nome, config: lerConfigAtual_() } });
      state.modelos = await Api.chamar('listarModelosRelatorio');
      document.getElementById('relModeloSel').innerHTML = opcoesModelosHtml_();
      document.getElementById('relNomeModelo').value = '';
      UI.toast('Modelo salvo.', 'sucesso');
    } catch (e) { UI.toast('Falha ao salvar modelo. ' + (e.message || ''), 'erro'); }
  }

  /** Escolher um modelo na lista já aplica as escolhas dele (e a prévia acompanha). */
  function carregarModeloSelecionado_() {
    const id = valId_('relModeloSel');
    if (!id) return;
    const m = state.modelos.filter(x => String(x.id) === String(id))[0];
    if (!m) return;
    if (aplicarConfig_(m.config)) UI.toast('Modelo "' + m.nome + '" carregado.', 'sucesso');
    else UI.toast('Este modelo não pode ser usado aqui.', 'erro');
  }

  async function excluirModeloSelecionado_() {
    const id = valId_('relModeloSel');
    if (!id) { UI.toast('Selecione um modelo.', 'erro'); return; }
    if (!confirm('Excluir este modelo de relatório?')) return;
    try {
      await Api.chamar('excluirModeloRelatorio', { id });
      state.modelos = await Api.chamar('listarModelosRelatorio');
      document.getElementById('relModeloSel').innerHTML = opcoesModelosHtml_();
      UI.toast('Modelo excluído.', 'sucesso');
    } catch (e) { UI.toast('Falha ao excluir. ' + (e.message || ''), 'erro'); }
  }

  // ----- saída CSV -----
  function baixarCsv_(dados, config) {
    const sep = ';';
    const esc = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const linhaCsv = arr => arr.join(sep);
    const cab = linhaCsv(dados.colunas.map(c => esc(c.rotulo)));
    const corpo = dados.linhas.map(r => linhaCsv(dados.colunas.map(c =>
      c.tipo === 'moeda' ? esc(Number(r[c.key] || 0).toFixed(2).replace('.', ',')) : esc(r[c.key])
    )));
    const csv = '﻿' + [cab].concat(corpo).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'relatorio_' + config.fonte + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ----- tabela e gráfico (usados pela saída final E pela prévia) -----
  function periodoTexto_(config) {
    const f = config.filtros || {};
    const lista = v => (v.length > 4 ? v.slice(0, 4).join(', ') + ' +' + (v.length - 4) : v.join(', '));
    if (Array.isArray(f.competencia) && f.competencia.length) return lista(f.competencia);
    if (Array.isArray(f.ano) && f.ano.length) return (f.ano.length === 1 ? 'ano ' : 'anos ') + lista(f.ano);
    if (f.competenciaInicio && f.competenciaFim) return f.competenciaInicio + ' a ' + f.competenciaFim;
    if (f.competenciaInicio) return 'a partir de ' + f.competenciaInicio;
    if (f.competenciaFim) return 'até ' + f.competenciaFim;
    return '';
  }

  /**
   * Tabela com grupos, subtotais e total geral. grupoDe(linha) devolve o nome
   * do grupo (ou null = sem agrupar). limites (só na prévia) corta linhas e
   * grupos mostrados, mas subtotais e total geral somam sempre tudo.
   */
  function tabelaRelatorioHtml_(linhas, cols, grupoDe, limites, opcoes) {
    const arrastavel = !!(opcoes && opcoes.arrastavel);
    const moedaCols = cols.filter(c => c.tipo === 'moeda');
    const cel = (v, tipo) => tipo === 'moeda' ? UI.formatarMoeda(Number(v || 0)) : (v == null ? '' : UI.escaparHtml(String(v)));
    const linhaHtml = r => `<tr>${cols.map(c => `<td class="${c.tipo === 'moeda' ? 'rel-num' : ''}">${cel(r[c.key], c.tipo)}</td>`).join('')}</tr>`;
    const somar = (lista, tot) => lista.forEach(r => moedaCols.forEach(c => { tot[c.key] = (tot[c.key] || 0) + Number(r[c.key] || 0); }));
    const mais = (n, texto) => `<tr class="rel-mais"><td colspan="${cols.length}">… mais ${n} ${texto}</td></tr>`;

    // Na prévia o cabeçalho é arrastável para reordenar (ver ligarArrasteColunas_).
    const thArraste = c => arrastavel ? ` draggable="true" data-col="${UI.escaparHtml(c.key)}" title="Arraste para mudar a ordem"` : '';
    const thead = `<thead><tr>${cols.map(c => `<th class="${c.tipo === 'moeda' ? 'rel-num' : ''}${arrastavel ? ' rel-th-arrastavel' : ''}"${thArraste(c)}>${UI.escaparHtml(c.rotulo)}</th>`).join('')}</tr></thead>`;
    const totGeral = {};
    somar(linhas, totGeral);
    let tbody = '';

    if (grupoDe) {
      const grupos = {};
      linhas.forEach(r => { const g = grupoDe(r); (grupos[g] = grupos[g] || []).push(r); });
      const chaves = Object.keys(grupos).sort();
      const mostrar = limites ? chaves.slice(0, limites.maxGrupos) : chaves;
      mostrar.forEach(g => {
        const lista = grupos[g];
        tbody += `<tr class="rel-grupo"><td colspan="${cols.length}">${UI.escaparHtml(g)}${limites ? ` <span class="rel-grupo-n">(${lista.length})</span>` : ''}</td></tr>`;
        const vis = limites ? lista.slice(0, limites.linhasPorGrupo) : lista;
        vis.forEach(r => { tbody += linhaHtml(r); });
        if (lista.length > vis.length) tbody += mais(lista.length - vis.length, 'linha(s) neste grupo');
        const sub = {};
        somar(lista, sub);
        if (moedaCols.length || !limites) tbody += linhaTotaisHtml_('Subtotal ' + g, cols, sub, 'rel-subtotal');
      });
      if (chaves.length > mostrar.length) tbody += mais(chaves.length - mostrar.length, 'grupo(s)');
    } else {
      const vis = limites ? linhas.slice(0, limites.maxLinhas) : linhas;
      vis.forEach(r => { tbody += linhaHtml(r); });
      if (linhas.length > vis.length) tbody += mais(linhas.length - vis.length, 'linha(s)');
    }

    const tfoot = moedaCols.length ? linhaTotaisHtml_(limites ? `TOTAL GERAL (${linhas.length})` : 'TOTAL GERAL', cols, totGeral, 'rel-total') : '';
    return `<table class="rel-tabela">${thead}<tbody>${tbody}</tbody><tfoot>${tfoot}</tfoot></table>`;
  }

  function linhaTotaisHtml_(rotulo, cols, totais, classe) {
    return `<tr class="${classe}">${cols.map((c, i) =>
      i === 0 ? `<td>${UI.escaparHtml(rotulo)}</td>`
        : `<td class="${c.tipo === 'moeda' ? 'rel-num' : ''}">${c.tipo === 'moeda' ? UI.formatarMoeda(totais[c.key] || 0) : ''}</td>`
    ).join('')}</tr>`;
  }

  function graficoRelatorioHtml_(linhas, grupoDe, moedaCol, dim, limite) {
    const grupos = {};
    linhas.forEach(r => { const g = grupoDe(r); grupos[g] = (grupos[g] || 0) + Number(r[moedaCol.key] || 0); });
    const todos = Object.keys(grupos).map(k => ({ label: k, valor: grupos[k] })).sort((a, b) => b.valor - a.valor);
    const arr = limite ? todos.slice(0, limite) : todos;
    const max = Math.max.apply(null, arr.map(a => a.valor)) || 1;
    const barras = arr.map(a => `
      <div class="rel-bar-linha">
        <div class="rel-bar-rot" title="${UI.escaparHtml(a.label)}">${UI.escaparHtml(a.label)}</div>
        <div class="rel-bar-trilho"><div class="rel-bar-fill" style="width:${(max > 0 ? Math.max(0, a.valor) / max * 100 : 0).toFixed(1)}%"></div></div>
        <div class="rel-bar-val">${UI.formatarMoeda(a.valor)}</div>
      </div>`).join('');
    const resto = todos.length > arr.length ? `<p class="rel-hint">… e mais ${todos.length - arr.length} grupo(s) no relatório.</p>` : '';
    return `<div class="rel-grafico"><h2>${UI.escaparHtml(moedaCol.rotulo)} por ${UI.escaparHtml(ROTULO_DIMENSAO_[dim] || dim)}</h2>${barras}${resto}</div>`;
  }

  // ----- saída Visualizar/PDF (janela de impressão) -----
  function relatorioParaHtml_(dados, config) {
    const cols = dados.colunas;
    const moedaCols = cols.filter(c => c.tipo === 'moeda');
    const periodo = periodoTexto_(config);
    const grupoDe = dados.agruparPor ? (r => r.__grupo) : null;

    let html = `<div class="rel-doc">
      <h1>Relatório · ${UI.escaparHtml(dados.fonte_rotulo)}</h1>
      <p class="rel-meta">${periodo ? 'Período: ' + UI.escaparHtml(periodo) + ' · ' : ''}Emitido em ${UI.escaparHtml(UI.formatarData(dados.emitido_em) || '')} · ${dados.total_linhas} registro(s)</p>`;
    if (config.incluirGrafico && grupoDe && moedaCols.length) {
      html += graficoRelatorioHtml_(dados.linhas, grupoDe, moedaCols[0], dados.agruparPor);
    }
    html += tabelaRelatorioHtml_(dados.linhas, cols, grupoDe, null);
    if (!dados.linhas.length) html += '<p class="rel-vazio">Nenhum registro para os filtros escolhidos.</p>';
    html += `</div>`;
    return html;
  }

  function abrirJanelaImpressao_(htmlRelatorio, autoImprimir) {
    const win = window.open('', '_blank');
    if (!win) { UI.toast('Permita pop-ups para gerar/visualizar o relatório.', 'erro'); return; }
    const script = autoImprimir ? '<scr' + 'ipt>window.onload=function(){setTimeout(function(){window.print();},250);};</scr' + 'ipt>' : '';
    win.document.write('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório GAOCG</title><style>' + CSS_IMPRESSAO_ + '</style></head><body>' + htmlRelatorio + script + '</body></html>');
    win.document.close();
  }

  const CSS_IMPRESSAO_ = `
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #0f172a; margin: 24px; }
    .rel-doc h1 { font-size: 18px; margin: 0 0 4px; color: #1e3a8a; }
    .rel-meta { font-size: 12px; color: #64748b; margin: 0 0 16px; }
    .rel-grafico { margin: 0 0 20px; }
    .rel-grafico h2 { font-size: 13px; margin: 0 0 8px; color: #334155; }
    .rel-bar-linha { display: grid; grid-template-columns: 180px 1fr 120px; align-items: center; gap: 10px; margin-bottom: 6px; }
    .rel-bar-rot { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .rel-bar-trilho { background: #eef2f7; border-radius: 5px; height: 16px; overflow: hidden; }
    .rel-bar-fill { height: 100%; background: #2a78d6; border-radius: 5px; }
    .rel-bar-val { font-size: 12px; text-align: right; }
    table.rel-tabela { width: 100%; border-collapse: collapse; font-size: 12px; }
    .rel-tabela th, .rel-tabela td { border: 1px solid #d7dbe2; padding: 5px 8px; text-align: left; }
    .rel-tabela thead th { background: #1e3a8a; color: #fff; }
    .rel-num { text-align: right; font-variant-numeric: tabular-nums; }
    .rel-grupo td { background: #eef2f7; font-weight: 700; }
    .rel-subtotal td { background: #f7f9fc; font-weight: 600; }
    .rel-total td { background: #dbeafe; font-weight: 700; }
    .rel-vazio { color: #64748b; font-size: 13px; }
    @media print { body { margin: 0; } .rel-tabela thead th { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  `;

  return { abrir, abrirParaTela, gerarComConfig };
})();
