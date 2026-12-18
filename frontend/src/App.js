import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { createBrowserRouter, createRoutesFromElements, Link as RouterLink, Navigate, Outlet, Route, RouterProvider, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { UnsavedChangesProvider, useGuardedNavigation } from './components/ui/unsavedChanges';
import {
  AppBar,
  Box,
  Collapse,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Toolbar,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import MenuIcon from '@mui/icons-material/Menu';
import HomeIcon from '@mui/icons-material/Home';
import DashboardIcon from '@mui/icons-material/Dashboard';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import GroupsIcon from '@mui/icons-material/Groups';
import BadgeIcon from '@mui/icons-material/Badge';
import HistoryIcon from '@mui/icons-material/History';
import FamilyRestroomIcon from '@mui/icons-material/FamilyRestroom';
import CelebrationIcon from '@mui/icons-material/Celebration';
import HikingIcon from '@mui/icons-material/Hiking';
import ConfirmationNumberIcon from '@mui/icons-material/ConfirmationNumber';
import PlaylistAddCheckIcon from '@mui/icons-material/PlaylistAddCheck';
import RequestQuoteIcon from '@mui/icons-material/RequestQuote';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import PaidIcon from '@mui/icons-material/Paid';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import SettingsIcon from '@mui/icons-material/Settings';
import ManageAccountsIcon from '@mui/icons-material/ManageAccounts';
import SecurityIcon from '@mui/icons-material/Security';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';
import LogoutIcon from '@mui/icons-material/Logout';
import PasswordIcon from '@mui/icons-material/Password';
import DevicesIcon from '@mui/icons-material/Devices';
import TuneIcon from '@mui/icons-material/Tune';
import BuildIcon from '@mui/icons-material/Build';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { useColorMode } from './theme/AppThemeProvider';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { createGridPreferencesRepository } from './auth/gridPreferencesRepository';
import { GridPreferencesEnvironmentProvider } from './shared/components/3TonDataGrid/persistence/environment';
import { GuestRoute, RequireAuth, RequireAdmin, RequireMenu } from './auth/RequireAuth';
import { hasMenu, isDirigente, visibleNav } from './auth/accessPolicy';
import LoginPage from './components/auth/LoginPage';
import ChangePasswordPage from './components/auth/ChangePasswordPage';
import SessionsPage from './components/auth/SessionsPage';
import NotificacoesCredito from './components/NotificacoesCredito';
import InicioPage from './components/Agenda/InicioPage';
import DashboardPage from './components/cadastros/DashboardPage';
import HistoricoAssociadoPage from './components/cadastros/HistoricoAssociadoPage';
import {
  AtividadesComAtalho,
  AssociadoPage,
  EventoPage,
  RamoPage,
  ResponsavelPage,
  SessaoPage,
} from './components/cadastros/CadastroPages';
import LancamentoPage from './components/cadastros/LancamentoPage';
import LancamentoLotePage from './components/cadastros/LancamentoLotePage';
import SolicitacaoPage from './components/cadastros/SolicitacaoPage';
import BaixaPage from './components/cadastros/BaixaPage';
import PrestacaoContasPage from './components/prestacao/PrestacaoContasPage';
import { ExtratoCaixasPage, PosicaoCaixasPage } from './components/caixas/CaixasPages';
import CaixaDocumentosPage from './components/caixas/CaixaDocumentosPage';
import EventoContasPage from './components/caixas/EventoContasPage';
import ParametroPage from './components/cadastros/ParametroPage';
import AutorizacoesPage from './components/autorizacoes/AutorizacoesPage';
import UsuariosPage from './components/cadastros/UsuariosPage';
import AcessoMenusPage from './components/cadastros/AcessoMenusPage';
import ImportacaoPaxtuPage from './components/ferramentas/ImportacaoPaxtuPage';

const DRAWER_WIDTH = 280;
const PAGE_GUTTERS = { xs: 2, sm: 3, md: 4 };
const TOOLBAR_HEIGHT = { xs: '64px', sm: '72px' };
const HEADER_HEIGHT = {
  xs: `calc(${TOOLBAR_HEIGHT.xs} + 1px)`,
  sm: `calc(${TOOLBAR_HEIGHT.sm} + 1px)`,
}; // Inclui a borda inferior do AppBar.

const navItems = [
  { to: '/', menuId: 'inicio', label: 'Início', icon: <HomeIcon /> },
  { to: '/dashboard', menuId: 'dashboard', label: 'Dashboard gerencial', icon: <DashboardIcon /> },
  { to: '/ramos', menuId: 'ramos', label: 'Ramos', icon: <AccountTreeIcon />, staff: true },
  { to: '/sessoes', menuId: 'sessoes', label: 'Seções', icon: <GroupsIcon />, staff: true },
  {
    id: 'grupo-associado',
    label: 'Associado',
    icon: <BadgeIcon />,
    children: [
      { to: '/associados', menuId: 'associados', label: 'Cadastro', icon: <BadgeIcon />, staff: true },
      { to: '/associados/historico', menuId: 'historico-associado', label: 'Consultar Histórico', icon: <HistoryIcon />, gestor: true },
    ],
  },
  { to: '/responsaveis', menuId: 'responsaveis', label: 'Responsáveis', icon: <FamilyRestroomIcon />, staff: true },
  { to: '/eventos', menuId: 'eventos', label: 'Eventos', icon: <CelebrationIcon />, staff: true },
  {
    id: 'atividades', label: 'Atividades', icon: <HikingIcon />,
    children: [
      { to: '/atividades', menuId: 'atividades', label: 'Cadastro', icon: <HikingIcon />, staff: true },
      { to: '/atividades/prestacoes', menuId: 'prestacao-contas', label: 'Prestação de contas', icon: <RequestQuoteIcon /> },
      { to: '/atividades/autorizacoes', menuId: 'autorizacoes-atividades', label: 'Autorizações de Atividades Externas', icon: <HikingIcon /> },
    ],
  },
  {
    id: 'creditos',
    label: 'Créditos',
    icon: <PaidIcon />,
    children: [
      { to: '/lancamentos', menuId: 'lancamentos', label: 'Lançamento de créditos', icon: <ConfirmationNumberIcon />, gestor: true },
      { to: '/lancamentos-lote', menuId: 'lancamentos-lote', label: 'Lançamento em lote', icon: <PlaylistAddCheckIcon />, gestor: true },
      { to: '/solicitacoes', menuId: ['solicitacoes', 'solicitacoes-ramo'], label: 'Solicitação de créditos', icon: <RequestQuoteIcon /> },
      { to: '/baixas', menuId: 'baixas', label: 'Baixa de créditos', icon: <AccountBalanceWalletIcon />, gestor: true },
    ],
  },
  {
    id: 'caixas',
    label: 'Caixas',
    icon: <AccountBalanceWalletIcon />,
    children: [
      { to: '/caixas/posicao', menuId: 'caixas-posicao', label: 'Posição dos Caixas', icon: <PaidIcon /> },
      { to: '/caixas/extrato', menuId: 'caixas-extrato', label: 'Extrato de Movimentações', icon: <HistoryIcon /> },
      { to: '/caixas/doacoes', menuId: 'caixas-doacoes', label: 'Lançamento de Doações', icon: <PaidIcon /> },
      { to: '/caixas/solicitacoes', menuId: 'caixas-solicitacoes', label: 'Solicitação de Recursos', icon: <RequestQuoteIcon /> },
      { to: '/caixas/autorizacao', menuId: 'caixas-autorizacao', label: 'Autorização e Baixa de Recursos', icon: <AccountBalanceWalletIcon /> },
      { to: '/caixas/transferencias', menuId: 'caixas-transferencias', label: 'Transferências entre Caixas', icon: <AccountBalanceWalletIcon /> },
      { to: '/caixas/prestacao-eventos', menuId: 'caixas-prestacao-eventos', label: 'Prestação de Contas de Eventos', icon: <CelebrationIcon /> },
    ],
  },
  { to: '/configuracoes', menuId: 'configuracoes', label: 'Configurações gerais', icon: <SettingsIcon />, gestor: true },
  {
    id: 'ferramentas',
    label: 'Ferramentas',
    icon: <BuildIcon />,
    children: [
      { to: '/ferramentas/importacao-paxtu', menuId: 'importacao-paxtu', label: 'Importação de Associados do PAXTU', icon: <UploadFileIcon />, somenteAdmin: true },
    ],
  },
  {
    id: 'seguranca',
    label: 'Segurança',
    icon: <SecurityIcon />,
    children: [
      { to: '/usuarios', menuId: 'usuarios', label: 'Usuários', icon: <ManageAccountsIcon />, gestor: true },
      { to: '/acesso-menus', menuId: 'acesso-menus', label: 'Controle de acesso de usuários', icon: <TuneIcon />, somenteAdmin: true },
      { to: '/conta/acessos', menuId: 'conta-acessos', label: 'Meus acessos', icon: <DevicesIcon /> },
      { to: '/conta/senha', menuId: 'conta-senha', label: 'Alterar minha senha', icon: <PasswordIcon /> },
    ],
  },
];

function getPageTitle(pathname) {
  for (const item of navItems) {
    if (item.to === pathname) return item.label;
    const child = item.children?.find((entry) => entry.to === pathname);
    if (child) return child.label;
  }
  return 'ScountaS';
}

function NavLink({ item, pathname, onNavigate, nested }) {
  const selected = pathname === item.to;
  return (
    <ListItemButton
      component={RouterLink}
      to={item.to}
      selected={selected}
      onClick={onNavigate}
      sx={nested ? { marginInlineStart: '24px' } : undefined}
    >
      <ListItemIcon sx={{ minWidth: 40, color: selected ? 'primary.main' : 'text.secondary' }}>
        {item.icon}
      </ListItemIcon>
      <ListItemText primary={item.label} primaryTypographyProps={{ fontWeight: selected ? 700 : 550 }} />
    </ListItemButton>
  );
}

function NavGroup({ item, pathname, onNavigate, quantidadePendente }) {
  const childSelected = item.children.some((child) => child.to === pathname);
  const [open, setOpen] = useState(true);
  return (
    <>
      <ListItemButton
        onClick={() => setOpen((value) => !value)}
        selected={childSelected && !open}
        aria-expanded={open}
      >
        <ListItemIcon sx={{ minWidth: 40, color: childSelected ? 'primary.main' : 'text.secondary' }}>
          {item.icon}
        </ListItemIcon>
        <ListItemText primary={item.label} primaryTypographyProps={{ fontWeight: childSelected ? 700 : 550 }} />
        {open ? <ExpandLess /> : <ExpandMore />}
      </ListItemButton>
      <Collapse in={open} timeout="auto" unmountOnExit>
        <List disablePadding>
          {item.children.map((child) => (
            <NavLink key={child.to} item={child.to === '/baixas' && quantidadePendente ? { ...child, label: `${child.label} (${quantidadePendente})` } : child} pathname={pathname} onNavigate={onNavigate} nested />
          ))}
        </List>
      </Collapse>
    </>
  );
}

function perfilLabel(user) {
  if (!user) return '';
  if (user.perfil === 'ADMIN') return 'Administrador';
  if (user.perfil === 'RESPONSAVEL') return 'Responsável';
  return user.categoria || 'Equipe';
}

function BaixaRoute() {
  const location = useLocation();
  const aba = new URLSearchParams(location.search).get('situacao');
  return <BaixaPage key={location.key} abaInicial={aba === 'AUTORIZADA' ? aba : 'ABERTA'} />;
}

function SolicitacaoRoute() {
  const location = useLocation();
  return <SolicitacaoPage consultaId={location.state?.consultarSolicitacao} navegacao={location.key} />;
}

function DashboardRoute() {
  const navegar = useNavigate();
  return <DashboardPage navegar={navegar} />;
}

const router = createBrowserRouter(createRoutesFromElements(
  <>
    <Route path="/login" element={<GuestRoute><LoginPage /></GuestRoute>} />
    <Route element={<RequireAuth><UnsavedChangesProvider><AppContent /></UnsavedChangesProvider></RequireAuth>}>
      <Route path="/" element={<InicioPage />} />
      <Route path="/dashboard" element={<RequireMenu menuId="dashboard"><DashboardRoute /></RequireMenu>} />
      <Route path="/ramos" element={<RequireMenu menuId="ramos"><RamoPage /></RequireMenu>} />
      <Route path="/sessoes" element={<RequireMenu menuId="sessoes"><SessaoPage /></RequireMenu>} />
      <Route path="/associados" element={<RequireMenu menuId="associados"><AssociadoPage /></RequireMenu>} />
      <Route path="/associados/historico" element={<RequireMenu menuId="historico-associado"><HistoricoAssociadoPage /></RequireMenu>} />
      <Route path="/responsaveis" element={<RequireMenu menuId="responsaveis"><ResponsavelPage /></RequireMenu>} />
      <Route path="/eventos" element={<RequireMenu menuId="eventos"><EventoPage /></RequireMenu>} />
      <Route path="/atividades" element={<RequireMenu menuId="atividades"><AtividadesComAtalho /></RequireMenu>} />
      <Route path="/atividades/prestacoes" element={<RequireMenu menuId="prestacao-contas"><PrestacaoContasPage /></RequireMenu>} />
      <Route path="/atividades/autorizacoes" element={<RequireMenu menuId="autorizacoes-atividades"><AutorizacoesPage /></RequireMenu>} />
      <Route path="/lancamentos" element={<RequireMenu menuId="lancamentos"><LancamentoPage /></RequireMenu>} />
      <Route path="/lancamentos-lote" element={<RequireMenu menuId="lancamentos-lote"><LancamentoLotePage /></RequireMenu>} />
      <Route path="/solicitacoes" element={<RequireMenu menuId={['solicitacoes', 'solicitacoes-ramo']}><SolicitacaoRoute /></RequireMenu>} />
      <Route path="/solicitacoes-ramo" element={<Navigate to="/solicitacoes" replace />} />
      <Route path="/baixas" element={<RequireMenu menuId="baixas"><BaixaRoute /></RequireMenu>} />
      <Route path="/caixas/posicao" element={<RequireMenu menuId="caixas-posicao"><PosicaoCaixasPage /></RequireMenu>} />
      <Route path="/caixas/extrato" element={<RequireMenu menuId="caixas-extrato"><ExtratoCaixasPage /></RequireMenu>} />
      <Route path="/caixas/doacoes" element={<RequireMenu menuId="caixas-doacoes"><CaixaDocumentosPage key="doacoes" tipo="DOACAO" /></RequireMenu>} />
      <Route path="/caixas/solicitacoes" element={<RequireMenu menuId="caixas-solicitacoes"><CaixaDocumentosPage key="solicitacoes" tipo="SOLICITACAO" /></RequireMenu>} />
      <Route path="/caixas/autorizacao" element={<RequireMenu menuId="caixas-autorizacao"><CaixaDocumentosPage key="autorizacao" tipo="SOLICITACAO" financeiro /></RequireMenu>} />
      <Route path="/caixas/transferencias" element={<RequireMenu menuId="caixas-transferencias"><CaixaDocumentosPage key="transferencias" tipo="TRANSFERENCIA" /></RequireMenu>} />
      <Route path="/caixas/prestacao-eventos" element={<RequireMenu menuId="caixas-prestacao-eventos"><EventoContasPage /></RequireMenu>} />
      <Route path="/configuracoes" element={<RequireMenu menuId="configuracoes"><ParametroPage /></RequireMenu>} />
      <Route path="/usuarios" element={<RequireMenu menuId="usuarios"><UsuariosPage /></RequireMenu>} />
      <Route path="/ferramentas/importacao-paxtu" element={<RequireAdmin><ImportacaoPaxtuPage /></RequireAdmin>} />
      <Route path="/acesso-menus" element={<RequireAdmin><AcessoMenusPage /></RequireAdmin>} />
      <Route path="/percentual" element={<Navigate to="/configuracoes" replace />} />
      <Route path="/conta/acessos" element={<RequireMenu menuId="conta-acessos"><SessionsPage /></RequireMenu>} />
      <Route path="/conta/senha" element={<RequireMenu menuId="conta-senha"><ChangePasswordPage /></RequireMenu>} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </>,
));

function App() {
  return <AuthProvider><RouterProvider router={router} /></AuthProvider>;
}

function AppContent() {
  const requestNavigation = useGuardedNavigation();
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [desktopOpen, setDesktopOpen] = useState(true);
  const location = useLocation();
  const usesDocumentScroll = Boolean(useMatch('/dashboard'));
  const pageTitle = getPageTitle(location.pathname);
  const contentRef = useRef(null);
  const { mode, toggleColorMode } = useColorMode();
  const { logout, user } = useAuth();
  const userId = user?.id;
  const gridPreferences = useMemo(() => {
    if (userId == null) return null;
    const repository = createGridPreferencesRepository();
    return { screen: 'scountas', userId: String(userId), createRepository: () => repository };
  }, [userId]);
  const navigate = useNavigate();
  const [contagem, setContagem] = useState(null);
  const quantidadePendente = contagem?.usuarioId === userId ? contagem?.total : 0;
  const registrarQuantidade = React.useCallback((total) => setContagem({ usuarioId: userId, total }), [userId]);
  const financeiro = hasMenu(user, 'baixas');
  const historico = hasMenu(user, 'prestacao-contas', 'caixas-solicitacoes', 'caixas-autorizacao',
    'atividades', 'caixas-extrato', 'caixas-doacoes', 'caixas-prestacao-eventos', 'autorizacoes-atividades')
    || Boolean(user?.associadoId && (!isDirigente(user) || hasMenu(user, 'solicitacoes', 'solicitacoes-ramo')));
  const items = visibleNav(navItems, user);
  const [grupo, setGrupo] = useState({ nome: '', numeral: '' });

  useLayoutEffect(() => {
    if (usesDocumentScroll) window.scrollTo(0, 0);
    else if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [location.pathname, usesDocumentScroll]);

  useEffect(() => {
    let ativo = true;
    const carregar = () => {
      axios.get('/api/grupo', { params: { marca: '1' } })
        .then(({ data }) => {
          if (ativo) setGrupo({ nome: data.nome || '', numeral: data.numeral || '' });
        })
        .catch(() => {});
    };
    carregar();
    window.addEventListener('scountas-grupo', carregar);
    return () => {
      ativo = false;
      window.removeEventListener('scountas-grupo', carregar);
    };
  }, []);

  const handleDrawerToggle = () => {
    if (isDesktop) setDesktopOpen((prev) => !prev);
    else setMobileOpen((prev) => !prev);
  };

  const closeMobileDrawer = () => setMobileOpen(false);

  const drawerContent = useMemo(
    () => (
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <Box sx={{ px: 2.5, py: 2 }}>
          <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: '-0.02em' }}>
            Scounta$
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            Sistema Financeiro
          </Typography>
          {(grupo.nome || grupo.numeral) && (
            <Box sx={{ mt: 1.25 }}>
              {grupo.nome && (
                <Typography variant="body2" sx={{ fontWeight: 750, lineHeight: 1.3 }}>
                  {grupo.nome}
                </Typography>
              )}
              {grupo.numeral && (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  {grupo.numeral}
                </Typography>
              )}
            </Box>
          )}
        </Box>
        <Divider />
        <List sx={{ py: 1.5, flex: 1 }}>
          {items.map((item) => (
            item.children ? (
              <NavGroup
                key={item.id}
                quantidadePendente={quantidadePendente}
                item={item}
                pathname={location.pathname}
                onNavigate={isDesktop ? undefined : closeMobileDrawer}
              />
            ) : (
              <NavLink
                key={item.to}
                item={item}
                pathname={location.pathname}
                onNavigate={isDesktop ? undefined : closeMobileDrawer}
              />
            )
          ))}
        </List>
      </Box>
    ),
    [grupo.nome, grupo.numeral, isDesktop, items, location.pathname, quantidadePendente]
  );

  return (
    <Box sx={{
      display: 'flex',
      bgcolor: 'background.default',
      '@media screen': usesDocumentScroll ? {
        minHeight: '100vh',
        '@supports (height: 100dvh)': { minHeight: '100dvh' },
      } : {
        height: '100vh',
        '@supports (height: 100dvh)': { height: '100dvh' },
      },
    }}>
      <AppBar
        position="fixed"
        color="inherit"
        sx={{
          zIndex: (t) => t.zIndex.drawer + 1,
          bgcolor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.86 : 0.92),
          backdropFilter: 'blur(10px)',
        }}
      >
        <Toolbar
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: 'minmax(0, 1fr) auto minmax(116px, 1fr)', sm: 'minmax(0, 1fr) auto minmax(0, 1fr)' },
            alignItems: 'center',
            columnGap: 1,
            minHeight: TOOLBAR_HEIGHT,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
            <IconButton edge="start" color="inherit" aria-label="Abrir menu" onClick={handleDrawerToggle}>
              <MenuIcon />
            </IconButton>
            <Typography variant="h6" noWrap sx={{ fontWeight: 750, minWidth: 0 }}>
              {pageTitle}
            </Typography>
          </Box>
          <Box
            component="img"
            src="/SCOUNTAS_LOGO.png"
            alt="ScountaS"
            sx={{
              height: { xs: 40, sm: 52 },
              width: 'auto',
              maxWidth: { xs: 'min(112px, 30vw)', sm: 210 },
              objectFit: 'contain',
              justifySelf: 'center',
              display: 'block',
            }}
          />
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.5, minWidth: 0 }}>
            {(financeiro || historico) && <NotificacoesCredito
              key={`${user.id}-${financeiro}-${historico}`} usuarioId={user.id} financeiro={financeiro}
              historico={historico} onQuantidade={registrarQuantidade}
              onConsultar={(situacao) => navigate(`/baixas?situacao=${situacao}`)}
              onNavegar={navigate}
            />}
            {user && (
              <Box sx={{ display: { xs: 'none', sm: 'block' }, textAlign: 'right', mr: 1, minWidth: 0 }}>
                <Typography variant="body2" noWrap sx={{ fontWeight: 700, lineHeight: 1.2 }}>{user.nome}</Typography>
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>{perfilLabel(user)}</Typography>
              </Box>
            )}
            <IconButton
              color="inherit"
              sx={{ p: { xs: 0.75, sm: 1 } }}
              aria-label={mode === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
              onClick={toggleColorMode}
            >
              {mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}
            </IconButton>
            <IconButton
              color="inherit"
              sx={{ p: { xs: 0.75, sm: 1 } }}
              aria-label="Sair"
              onClick={() => requestNavigation(async () => {
                await logout();
                await navigate('/login');
              })}
            >
              <LogoutIcon />
            </IconButton>
          </Box>
        </Toolbar>
      </AppBar>

      <Box component="nav" sx={{ width: { xs: 0, md: desktopOpen ? DRAWER_WIDTH : 0 }, flexShrink: 0 }}>
        {!isDesktop && (
          <Drawer
            variant="temporary"
            open={mobileOpen}
            onClose={closeMobileDrawer}
            ModalProps={{ keepMounted: true }}
            sx={{ '& .MuiDrawer-paper': {
              width: { xs: '100%', sm: DRAWER_WIDTH }, top: HEADER_HEIGHT, bottom: 0, height: 'auto',
            } }}
          >
            {drawerContent}
          </Drawer>
        )}
        {isDesktop && (
          <Drawer
            variant="persistent"
            open={desktopOpen}
            sx={{ '& .MuiDrawer-paper': { width: DRAWER_WIDTH, top: HEADER_HEIGHT, bottom: 0, height: 'auto' } }}
          >
            {drawerContent}
          </Drawer>
        )}
      </Box>

      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          minHeight: 0,
          minWidth: 0,
        }}
      >
        <Box aria-hidden sx={{ height: HEADER_HEIGHT, flexShrink: 0 }} />
        <Box component="main" ref={contentRef} sx={{
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          ...(!usesDocumentScroll && { '@media screen': { overflow: 'auto' } }),
        }}>
          <Box sx={{
            width: '100%', minWidth: 0, px: PAGE_GUTTERS, py: { xs: 2.5, sm: 3, md: 4 },
            height: usesDocumentScroll ? 'auto' : '100%',
          }}>
            <GridPreferencesEnvironmentProvider key={userId} value={gridPreferences}>
              <Outlet />
            </GridPreferencesEnvironmentProvider>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

export default App;
