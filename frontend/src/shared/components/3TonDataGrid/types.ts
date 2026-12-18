import { type ReactNode, type Ref } from 'react'
import { type TagFilter } from 'shared/components/TagSearchPanel'

export type GridRowId = string | number
export type GridDataMode = 'client' | 'server'
export type GridEditMode = 'readonly' | 'cell' | 'row'
export type GridFilterMode = 'disabled' | 'locate' | 'filter-loaded' | 'server'
export type GridSelectionMode = 'none' | 'single' | 'multiple'
export type GridDensity = 'compact' | 'comfortable'
export type GridAlign = 'left' | 'center' | 'right'
export type GridPinned = 'left'

export type GridValueType =
  | 'text'
  | 'integer'
  | 'decimal'
  | 'currency'
  | 'date'
  | 'datetime'
  | 'boolean'
  | 'enum'
  | 'image'
  | 'custom'

export type GridAggregate = 'sum' | 'count' | 'countAll' | 'min' | 'max' | 'avg' | 'none'

/**
 * Conjunto sobre o qual os totais são calculados no modo client.
 * - `filtered`: todas as linhas que passam pelos filtros (todas as páginas);
 * - `page`: somente as linhas exibidas na página atual;
 * - `selected`: somente as linhas selecionadas.
 */
export type GridTotalsScope = 'filtered' | 'page' | 'selected'

export type GridFilterOperator =
  | 'contains'
  | 'startsWith'
  | 'equals'
  | 'notEquals'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'between'
  | 'isEmpty'
  | 'isNotEmpty'

export type GridLocateOperator = 'contains' | 'startsWith' | 'equals'

/**
 * Valor estruturado de filtro. Datas são ISO (`YYYY-MM-DD` ou
 * `YYYY-MM-DDTHH:mm`), números são `number`, booleanos são `boolean`.
 */
export type GridFilterValue = string | number | boolean

/** Aparência resolvida pela tela, sem regras de negócio ou cores fixas na grid. */
export interface GridAppearance {
  backgroundColor?: string
  color?: string
  fontWeight?: number | 'normal' | 'bold'
  fontStyle?: 'normal' | 'italic'
  /** Explicação acessível pelo título da linha/célula, sem substituir o valor. */
  description?: string
}
export interface GridAppearanceContext { selected: boolean }

export interface GridEnumOption {
  value: string | number
  label: string
}

/**
 * Definição de coluna. Callbacks usam sintaxe de método para permitir
 * que `GridColumnDef<Row, number>` seja atribuído a `GridColumnDef<Row>`.
 */
export interface GridColumnDef<TRow, TValue = unknown> {
  id: string
  /** Identidade de persistência quando o id público depende da definição dinâmica. */
  preferenceKey?: string
  header: string
  accessor: keyof TRow | ((row: TRow) => TValue)
  valueType?: GridValueType
  /** Largura inicial em px. Sem largura, a coluna participa do auto-fit inicial. */
  width?: number
  minWidth?: number
  maxWidth?: number
  align?: GridAlign
  /** Visibilidade padrão (default `true`). */
  visible?: boolean
  hideable?: boolean
  reorderable?: boolean
  resizable?: boolean
  sortable?: boolean
  filterable?: boolean
  /** Participa da pesquisa por tags e pode ser sugerida à barra integrada. Default true. */
  searchable?: boolean
  groupable?: boolean
  /** Edição exige `accessor` do tipo chave (`keyof TRow`). */
  editable?: boolean
  /** Consulta o texto integral da célula em um diálogo somente de leitura. */
  textPreview?: boolean
  /** Tipo do editor; não altera o tipo dos filtros, da ordenação ou da apresentação. */
  editorType?: GridValueType
  /** Valor do editor quando a célula apresenta uma descrição e grava outro identificador. */
  getEditValue?(row: TRow): unknown
  requiredFilter?: boolean
  /**
   * Identificador lógico acordado com o backend. Nunca SQL.
   * Default: o próprio `id` da coluna.
   */
  serverField?: string
  /**
   * Operadores de filtro desta coluna. Sem isto, vale o conjunto padrão do `valueType`.
   * Use para hidratar a lista devolvida pelo backend, sem inventar operador.
   */
  filterOperators?: readonly GridFilterOperator[]
  /** Operador inicial do editor quando não há filtro; deve estar entre os permitidos. */
  defaultFilterOperator?: GridFilterOperator
  pinned?: GridPinned
  wrapHeader?: boolean
  headerTooltip?: string
  enumOptions?: readonly GridEnumOption[]
  /** Casas decimais para `decimal` (default 2). */
  decimals?: number
  /** Sumário inicial; o usuário pode personalizar pelo menu da coluna. */
  aggregate?: GridAggregate
  /** Máscara numérica da origem para o sumário, sem alterar os valores calculados. */
  aggregateMask?: string
  /** Dados sensíveis: não copiados nem exportados, salvo opt-in explícito. */
  sensitive?: boolean
  copyable?: boolean
  exportable?: boolean
  format?(value: TValue, row: TRow): ReactNode
  /** Texto usado em cópia, exportação, auto-fit e localizar. */
  textValue?(value: TValue, row: TRow): string
  parseEditValue?(value: unknown, row: TRow): TValue
  validateEditValue?(value: TValue, row: TRow): string | null
  compare?(a: TValue, b: TValue): number
}

export interface GridSort {
  columnId: string
  direction: 'asc' | 'desc'
}

export interface GridFilter {
  columnId: string
  serverField?: string
  valueType: GridValueType
  operator: GridFilterOperator
  value?: GridFilterValue
  valueTo?: GridFilterValue
}

export interface GridQueryState {
  /** Página 1-based. */
  page: number
  pageSize: number
  sorting: GridSort[]
  filters: GridFilter[]
}

/** Catálogo completo da seção Ações do popup; o alvo pode ser nulo em listas vazias. */
export interface GridContextAction<TRow> {
  id: string
  label: string
  /** Rótulo resolvido com o alvo atual do popup; null representa uma lista sem linha. */
  getLabel?(row: TRow | null): string
  icon?: ReactNode
  tooltip?: string
  kind?: GridActionKind
  /** Superfície adicional ao popup. O callback continua recebendo null quando não há registro. */
  placement?: 'toolbar' | 'more'
  shortcut?: string
  dividerBefore?: boolean
  checked?: boolean
  disabled?: boolean | ((row: TRow | null) => boolean)
  hidden?: boolean | ((row: TRow | null) => boolean)
  onExecute(row: TRow | null): void | Promise<void>
}

export interface GridRowAction<TRow> {
  id: string
  label: string
  /** Rótulo do menu resolvido com o registro atual; label continua sendo o texto de referência dos atalhos. */
  getLabel?(row: TRow): string
  icon?: ReactNode
  tooltip?: string
  kind?: GridActionKind
  /** Superfície adicional ao popup. Fica desabilitada sem registro ativo. */
  placement?: 'toolbar' | 'more'
  /** Ex.: `Enter`, `Space`, `Ctrl+E`, `F2`, `Shift+Delete`. */
  shortcut?: string
  /** Marca a ação como primária (Enter/duplo clique) quando não há `onRowActivate`. */
  primary?: boolean
  dividerBefore?: boolean
  visible?(row: TRow): boolean
  disabled?(row: TRow): boolean
  onExecute(row: TRow): void | Promise<void>
}

export type GridActionKind = 'edit' | 'delete' | 'view' | 'report'

/** Critérios opcionais da tela, separados das tags e dos filtros de coluna da grade. */
export type GridAdditionalFilters = {
  activeCount: number
  onClear: () => void
  disabled?: boolean
  /** Permite voltar à primeira página quando um recorte compartilhado entre grades muda. */
  clientPageResetKey?: string
} & (
  | { dialog: { title: string; content: ReactNode }; onOpen?: never; open?: never; dialogId?: never }
  | { dialog?: never; onOpen: () => void; open: boolean; dialogId: string }
)

/**
 * Decisões de permissão já resolvidas pela tela.
 * O grid não conhece regras de negócio; apenas esconde/desabilita.
 * O backend continua sendo a autoridade de autorização.
 */
export interface GridPermissions {
  canAdd?: boolean
  canEdit?: boolean
  canDelete?: boolean
  canCopy?: boolean
  canExport?: boolean
  canEditCells?: boolean
}

export interface GridPreferenceKey {
  screen: string
  gridId: string
  userId?: string | number
  companyId?: string | number
  branchId?: string | number
  stateVersion?: number
}

export interface GridSavedColumn {
  id: string
  width?: number | null
  visible: boolean
  pinned?: GridPinned | null
  /** Ausente herda o padrão da tela; none desliga explicitamente. */
  aggregate?: GridAggregate
}

export interface GridSavedState {
  formatVersion: 1
  schemaVersion: number
  columns: GridSavedColumn[]
  density: GridDensity
  wrapCells: boolean
  sorting: GridSort[]
  groupBy: string[]
  groupsExpanded: boolean
  filterMode: GridFilterMode
  locateOperator: GridLocateOperator
  totalsScope: GridTotalsScope
  pageSize?: number
  filters?: GridFilter[]
  serverFilters?: GridFilter[]
  searchTags?: TagFilter[]
  /** Metadados de preferências da tela, independentes das colunas e dos filtros. */
  preferenceContext?: Record<string, string>
  savedAt: string
}

/**
 * Repositório de preferências injetado pela tela.
 * `load` devolve `unknown`: o grid valida (Zod) e migra o payload,
 * pois repositórios remotos/locais não são fontes confiáveis.
 */
export interface GridPreferencesRepository {
  /** Preservar documentos remotos desconhecidos, sem exclusão automática. */
  preserveInvalid?: boolean
  readCache?(key: GridPreferenceKey, defaults: GridSavedState): unknown
  stage?(key: GridPreferenceKey, state: GridSavedState): void
  hasDraft?(key: GridPreferenceKey): boolean
  discardDraft?(key: GridPreferenceKey, defaults: GridSavedState): Promise<unknown>
  load(key: GridPreferenceKey, defaults?: GridSavedState): Promise<unknown>
  save(key: GridPreferenceKey, state: GridSavedState, defaults?: GridSavedState): Promise<void>
  remove?(key: GridPreferenceKey): Promise<void>
}

export type GridPreferencesMigration = (state: unknown) => unknown

export interface GridPreferencesConfig {
  /** Alterar este token tenta carregar novamente após falha/conflito. */
  reloadToken?: number
  key: Omit<GridPreferenceKey, 'gridId'>
  repository: GridPreferencesRepository
  /** Versão do layout do grid no código. Incremente ao mudar colunas de forma incompatível. */
  schemaVersion: number
  /** Migrações puras: `migrations[n]` converte de `n` para `n + 1`. */
  migrations?: Readonly<Partial<Record<number, GridPreferencesMigration>>>
  /** Default `true`. Com `false`, aparece "Salvar visão atual". */
  autoSave?: boolean
  autoSaveDelayMs?: number
  /** Persistir filtros junto com o layout (default `false`). */
  persistFilters?: boolean
  onError?(error: unknown): void
}

export interface GridEditPatch<TRow> {
  rowId: GridRowId
  row: TRow
  /** Valores já convertidos por `parseEditValue`, indexados pelo `id` da coluna. */
  changes: Readonly<Record<string, unknown>>
}

/** Formatos padrão: csv/txt/html/xml/xlsx. Provedores externos podem registrar outros IDs. */
export type GridExportFormat = string

export interface GridExportColumn {
  id: string
  header: string
  valueType: GridValueType
}

export interface GridExportCell {
  text: string
  raw: unknown
  valueType: GridValueType
}

export interface GridExportData {
  title: string
  columns: GridExportColumn[]
  rows: GridExportCell[][]
  includeHeaders: boolean
}

export interface GridExportProvider {
  id: GridExportFormat
  label: string
  extension: string
  mimeType: string
  build(data: GridExportData): string | Blob
}

export interface GridExportAllRequest {
  format: GridExportFormat
  columnIds: string[]
  queryState: GridQueryState
  includeHeaders?: boolean
}

export interface GridExportProgress {
  loaded: number
  total: number
}

/** Coleta dados; a grid continua responsável por formatar e baixar o arquivo. */
export interface GridExportAllRowsRequest extends GridExportAllRequest {
  includeHeaders: boolean
  totalRows: number
  searchTags: readonly TagFilter[]
  signal: AbortSignal
  onProgress: (progress: GridExportProgress) => void
}

/** Recorte integral já filtrado/ordenado pelo servidor, nunca só a página atual. */
export interface GridGroupingRowsRequest {
  queryState: GridQueryState
  searchTags: readonly TagFilter[]
  totalRows: number
  signal: AbortSignal
  onProgress: (progress: GridExportProgress) => void
}
export interface GridGroupingStatus {
  active: boolean
  pending: boolean
  /** null quando não há falha. */
  error: unknown
}

export interface GridConfirmConfig<TRow> {
  title?: string
  description?(row: TRow): string
}

export interface GridEditingHandle<TRow extends object> {
  /** Confirma a edição atual; false conserva validação/falha e impede a ação externa. */
  commit(): Promise<boolean>
  /** Inicia por identidade nos dados carregados, confirmando antes a edição anterior. */
  startCellEdit(rowId: GridRowId, columnId: string): Promise<boolean>
  /** Mesmo recorte filtrado/ordenado do callback, antes da paginação. */
  getFilteredRows(): readonly TRow[]
  /** Substitui um DTO por identidade no snapshot integral atual; não confirma/edita nem faz I/O. */
  replaceGroupingRow?(rowId: GridRowId, row: TRow): boolean
}

export interface GridEditingStatus {
  active: boolean
  pending: boolean
  dirty: boolean
  rowId: GridRowId | null
  columnId: string | null
}

export interface ThreeTonDataGridProps<TRow extends object> {
  /** Estável e único na aplicação. Obrigatório para persistir preferências. */
  gridId?: string
  /** Incremente em mudanças incompatíveis. Inclusão e remoção de colunas preservam a versão. */
  stateVersion?: number
  rows: readonly TRow[]
  columns: readonly GridColumnDef<TRow>[]
  /** Catálogo de agrupamento; não cria colunas de layout/filtro/exportação. */
  groupingColumns?: readonly GridColumnDef<TRow>[]
  getRowId: (row: TRow) => GridRowId
  ariaLabel: string
  /** Rótulo acessível da linha (ex.: "Pedido 123"). Default: "Linha N". */
  getRowLabel?: (row: TRow) => string
  /** Cores CSS da tela. Seleção/foco continuam identificados; sem callback mantém o tema padrão. */
  getRowAppearance?: (row: TRow, context: GridAppearanceContext) => GridAppearance | null | undefined
  /** Sobrescreve somente as propriedades definidas da aparência da linha. */
  getCellAppearance?: (row: TRow, columnId: string, context: GridAppearanceContext) => GridAppearance | null | undefined
  dataMode?: GridDataMode
  editMode?: GridEditMode
  /** Para comandos externos que precisam confirmar o editor antes de ler o recorte. */
  editingRef?: Ref<GridEditingHandle<TRow>>
  /** Regra de disponibilidade por registro, revalidada antes de gravar. */
  canEditCell?: (row: TRow, columnId: string) => boolean
  onEditingStateChange?: (status: GridEditingStatus) => void
  /** Confirma ao sair do editor. Default false preserva os consumidores existentes. */
  commitOnBlur?: boolean
  filterMode?: GridFilterMode
  selectionMode?: GridSelectionMode
  /** Na seleção múltipla, false faz o clique comum apenas focar a linha. Default true. */
  selectOnRowClick?: boolean
  loading?: boolean
  error?: unknown
  errorMessage?: string
  /** Total de registros no servidor (modo server). */
  totalRows?: number
  queryState?: GridQueryState
  onQueryStateChange?: (state: GridQueryState) => void
  /**
   * Linhas efetivas após pesquisa/filtros/ordenação, antes da paginação e sem cabeçalhos de grupo.
   * No modo client cobre o conjunto fornecido. No modo server cobre somente a página recebida,
   * incluindo eventuais filtros locais; não representa todos os resultados no servidor.
   */
  onFilteredRowsChange?: (rows: readonly TRow[]) => void
  selectedRowIds?: ReadonlySet<GridRowId>
  defaultSelectedRowIds?: Iterable<GridRowId>
  onSelectionChange?: (ids: ReadonlySet<GridRowId>, rows: readonly TRow[]) => void
  onRowActivate?: (row: TRow) => void
  onFocusedRowChange?: (row: TRow | null) => void
  /** Permite ao owner proteger o host e pausar atualização enquanto consulta texto. */
  onTextPreviewOpenChange?: (open: boolean) => void
  /** Mudar o token transfere o foco à grid quando as linhas estiverem prontas. */
  focusRequest?: string | number
  /** Alvo opcional do mesmo token, por ID na página exibida; não seleciona nem ativa a linha. */
  focusRowId?: GridRowId
  /** Opt-in: revela ancestrais/página local do alvo já carregado; nunca busca página remota. */
  revealRowOnFocus?: boolean
  onAdd?: () => void
  onEdit?: (row: TRow) => void
  onDelete?: (row: TRow) => void | Promise<void>
  onRefresh?: () => void
  onRetry?: () => void
  rowActions?: readonly GridRowAction<TRow>[]
  /** Substitui a seção Ações do popup; copiar, coluna, grid e layout permanecem compartilhados. */
  contextActions?: readonly GridContextAction<TRow>[]
  permissions?: GridPermissions
  preferences?: GridPreferencesConfig
  /** Default true. Desligar apenas em grids temporárias sem personalização. */
  persistPreferences?: boolean
  /** Permite aguardar a restauração antes da primeira consulta remota. */
  onPreferencesStatusChange?: (status: 'disabled' | 'loading' | 'ready' | 'error') => void
  /** Contexto controlado que acompanha o layout, sem regras de domínio no grid. */
  preferenceContext?: Readonly<Record<string, string>>
  /** Contexto padrão usado ao remover as preferências pessoais. */
  defaultPreferenceContext?: Readonly<Record<string, string>>
  /** Chamado ao restaurar/remover um documento, antes de anunciar ready. */
  onPreferenceContextRestore?: (context: Readonly<Record<string, string>> | undefined) => void
  additionalFilters?: GridAdditionalFilters
  /** Conteúdo após os filtros adicionais e antes das ações da grade. */
  toolbarStart?: ReactNode
  /** Conteúdo livre à esquerda da toolbar (ex.: botões da tela). */
  toolbar?: ReactNode
  /** Oculta a barra visual, mantendo menus de coluna/contexto. Default true. */
  showToolbar?: boolean
  /** Em painéis pequenos, usa ícones para ações da linha e reduz a altura do estado vazio. */
  compactLayout?: boolean
  /** Troca Incluir por três pontos à esquerda, abrindo o mesmo popup contextual. Default false. */
  showActionsMenu?: boolean
  /** Oculta o rodapé apenas quando não há paginação ativa. Default true. */
  showFooter?: boolean
  emptyMessage?: string
  multiSort?: boolean
  /** Paginação client-side (default `true`). No modo server é sempre ativa. */
  pagination?: boolean
  pageSizeOptions?: readonly number[]
  defaultPageSize?: number
  virtualization?: boolean | 'auto'
  /** Altura do corpo rolável. Obrigatória para virtualização (default 560px). */
  height?: number | string
  /** Ocupa a altura restante de um pai flex com altura delimitada, em vez de usar height. */
  fillHeight?: boolean
  /** Altura mínima do corpo em linhas da densidade atual, quando fillHeight está ativo (padrão: 1). */
  minBodyRows?: number
  /** Exibe todas as linhas da página na altura natural, sem limite vertical ou virtualização. */
  autoHeight?: boolean
  density?: GridDensity
  wrapCells?: boolean
  enableGrouping?: boolean
  defaultGroupBy?: readonly string[]
  /** Expansão inicial ao abrir a grade ou agrupar por uma coluna. Padrão: true. */
  defaultGroupsExpanded?: boolean
  /** Server: carrega o resultado integral para agrupar na própria grid. */
  loadAllRowsForGrouping?: (request: GridGroupingRowsRequest) => Promise<readonly TRow[]>
  /** Se explícita, substitui a invalidação por referência de rows; o owner deve mudá-la a cada nova leitura real. */
  groupingRefreshKey?: string | number
  onGroupingStateChange?: (status: GridGroupingStatus) => void
  renderDetail?: (row: TRow) => ReactNode
  defaultTotalsScope?: GridTotalsScope
  /** Totais da tela, independentes do recorte e das preferências de sumário do grid. */
  fixedTotals?: { label: string; values: Readonly<Record<string, string>> }
  /** Totais globais vindos do servidor (modo server), indexados por coluna. */
  serverAggregates?: Readonly<Record<string, unknown>>
  /** Pede confirmação antes de excluir. `false` desativa. */
  confirmDelete?: GridConfirmConfig<TRow> | false
  /** Modo server: confirmar antes de emitir consulta sem nenhum filtro. */
  confirmUnfilteredLoad?: boolean
  /** Aplicar filtro ao perder o foco do editor (default `false`). */
  filterApplyOnBlur?: boolean
  /** Debounce (ms) para filtros de texto no modo server. `0` = somente Enter. */
  serverFilterDebounceMs?: number
  /** Permite usar ação com atalho Space como primária (fallback do Delphi). */
  spaceActivates?: boolean
  onEditCommit?: (patch: GridEditPatch<TRow>) => void | Promise<void>
  validateRow?: (row: TRow, changes: Readonly<Record<string, unknown>>) => string | null
  exportProviders?: readonly GridExportProvider[]
  exportFileName?: string
  /** Exportação de todos os resultados no servidor. Sem este callback, a opção não aparece. */
  onExportAllRequest?: (request: GridExportAllRequest) => void | Promise<void>
  /** Modo server: carrega todo o resultado filtrado, sem mudar a página exibida. Tem prioridade sobre o callback legado. */
  loadAllRowsForExport?: (request: GridExportAllRowsRequest) => Promise<readonly TRow[]>
  /**
   * Integra a barra: Ctrl+F e digitação/colagem na célula priorizam este callback.
   * Oculta o editor de filtro, localizar e modos de digitação dos menus.
   * A limpeza de filtros explícitos anteriores continua disponível quando existem.
   * `initialText` é o caractere ou o texto colado, para a pesquisa não perder o primeiro caractere.
   * `columnId` é a coluna pesquisável focada ao digitar/colar; null solicita busca geral
   * para a próxima entrada (Ctrl+F/menu), sem mudar a preferência permanente.
   */
  onSearchFocusRequest?: (initialText?: string, columnId?: string | null) => void
  /**
   * Pesquisa geral do grid. Filtra as linhas recebidas pelo texto exibido em qualquer coluna.
   * `ThreeTonDataGridWithSearch` preenche isto com as tags do painel.
   */
  searchTags?: readonly TagFilter[]
  /** No modo server os termos são enviados pela tela, sem refiltrar a página no cliente. */
  searchTagsMode?: 'client' | 'server'
  onSearchTagsRestore?: (tags: TagFilter[]) => void
  /**
   * Liga o filtro/localizar por coluna nesta instância.
   * Default: a flag global `COLUMN_FILTER_ENABLED` (hoje desligada).
   */
  enableColumnFilters?: boolean
}
