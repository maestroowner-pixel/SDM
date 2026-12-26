// SDM Web — desktop shell (sidebar nav), ported/adapted from native app/index.tsx.
// No MPC / 12 nm, no swipe carousel; optimized for 13"+ screens.
import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  Image,
  Modal,
  Animated,
  Easing,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { UI_THEME } from './utils/theme';
import { migrateFromOldDomain } from './utils/domainMigration';
import { t } from './utils/i18n';
import { DataProvider, useData } from './contexts/DataContext';
import { LanguageProvider } from './contexts/LanguageContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { SubscriptionProvider } from './contexts/SubscriptionContext';
import { SyncProvider } from './contexts/SyncContext';
import { DialogProvider } from './contexts/DialogContext';
import { SampleDataBanner } from './components/SampleDataBanner';
import { SyncPrompt } from './components/SyncPrompt';
import { PaywallScreen } from './screens/PaywallScreen';
import { PersonalScreen } from './screens/PersonalScreen';
import { DocumentsScreen } from './screens/DocumentsScreen';
import { SeaServiceScreen } from './screens/SeaServiceScreen';
import { BiometricsScreen } from './screens/BiometricsScreen';
import { EducationScreen } from './screens/EducationScreen';
import { NextOfKinScreen } from './screens/NextOfKinScreen';
import { NotesScreen } from './screens/NotesScreen';
import { QRScreen } from './screens/QRScreen';
import { CVScreen } from './screens/CVScreen';
import DPScreen from './screens/DPScreen';
import CraneScreen from './screens/CraneScreen';
import { ScansScreen } from './screens/ScansScreen';
import { SettingsScreen } from './screens/SettingsScreen';

type TabType =
  | 'personal' | 'documents' | 'seaService' | 'biometrics' | 'education'
  | 'nextOfKin' | 'notes' | 'qr' | 'cv' | 'scans' | 'dp' | 'crane' | 'settings';

const NAV_TABS: { id: TabType; icon: string; label: string; dpOnly?: boolean; craneOnly?: boolean }[] = [
  { id: 'personal',   icon: 'person',          label: 'personal.title' },
  { id: 'documents',  icon: 'document-text',   label: 'documents.title' },
  { id: 'seaService', icon: 'boat',            label: 'seaService.title' },
  { id: 'biometrics', icon: 'body',            label: 'biometrics.title' },
  { id: 'education',  icon: 'school',          label: 'education.title' },
  { id: 'nextOfKin',  icon: 'people',          label: 'nextOfKin.sections.emergencyContact' },
  { id: 'notes',      icon: 'create',          label: 'notes.title' },
  { id: 'qr',         icon: 'qr-code',         label: 'qr.title' },
  { id: 'cv',         icon: 'document',        label: 'cv.title' },
  { id: 'scans',      icon: 'document-attach', label: 'scans.title' },
  { id: 'dp',         icon: 'compass',         label: 'DP Log', dpOnly: true },
  { id: 'crane',      icon: 'construct',       label: 'Crane Log', craneOnly: true },
  { id: 'settings',   icon: 'settings',        label: 'settings.title' },
];

const Placeholder: React.FC<{ title: string; theme: any }> = ({ title, theme }) => (
  <View style={styles.placeholder}>
    <Ionicons name="construct-outline" size={64} color={theme.textSecondary} />
    <Text style={[styles.placeholderTitle, { color: theme.text }]}>{title}</Text>
    <Text style={[styles.placeholderSub, { color: theme.textSecondary }]}>
      Screen port in progress
    </Text>
  </View>
);

const Shell: React.FC = () => {
  const { state } = useData();
  const [activeTab, setActiveTab] = useState<TabType>('personal');
  const [showPaywall, setShowPaywall] = useState(false);
  const openPaywall = () => setShowPaywall(true);
  const isDark = state.theme === 'dark';
  const theme = isDark ? UI_THEME.colors.dark : UI_THEME.colors.light;

  const tabs = React.useMemo(
    () => NAV_TABS.filter(tab => (!tab.dpOnly || state.showDPScreen) && (!tab.craneOnly || state.showCraneScreen)),
    [state.showDPScreen, state.showCraneScreen]
  );

  useEffect(() => {
    if (!tabs.find(tab => tab.id === activeTab)) setActiveTab('personal');
  }, [tabs]);

  const activeLabel = () => {
    const tab = NAV_TABS.find(item => item.id === activeTab);
    return tab ? t(tab.label) : '';
  };

  const renderContent = () => {
    switch (activeTab) {
      case 'personal':   return <PersonalScreen />;
      case 'documents':  return <DocumentsScreen onOpenPaywall={openPaywall} />;
      case 'seaService': return <SeaServiceScreen onOpenPaywall={openPaywall} />;
      case 'biometrics': return <BiometricsScreen />;
      case 'education':  return <EducationScreen />;
      case 'nextOfKin':  return <NextOfKinScreen />;
      case 'notes':      return <NotesScreen />;
      case 'qr':         return <QRScreen />;
      case 'cv':         return <CVScreen onOpenPaywall={openPaywall} />;
      case 'scans':      return <ScansScreen />;
      case 'dp':         return <DPScreen />;
      case 'crane':      return <CraneScreen />;
      case 'settings':   return <SettingsScreen onOpenPaywall={openPaywall} />;
      default:           return <Placeholder title={activeLabel()} theme={theme} />;
    }
  };

  return (
    <LinearGradient colors={theme.background as any} style={styles.root}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.layout}>
        {/* Sidebar */}
        <View style={[styles.sidebar, { backgroundColor: theme.navBg }]}>
          <View style={styles.brand}>
            <Image source={require('./assets/images/logo-cube.png')} style={styles.brandLogo} resizeMode="contain" />
            <Text style={[styles.brandText, { color: theme.text }]}>SDM Web</Text>
          </View>
          <ScrollView showsVerticalScrollIndicator={false}>
            {tabs.map(tab => {
              const active = tab.id === activeTab;
              return (
                <SidebarItem
                  key={tab.id}
                  icon={tab.icon}
                  label={t(tab.label)}
                  active={active}
                  theme={theme}
                  onPress={() => setActiveTab(tab.id)}
                />
              );
            })}
          </ScrollView>
        </View>

        {/* Main */}
        <View style={styles.main}>
          <View style={[styles.header, { backgroundColor: theme.headerBg }]}>
            <Text style={[styles.headerTitle, { color: theme.text }]}>{activeLabel()}</Text>
          </View>
          <SampleDataBanner />
          <SyncPrompt />
          <View style={styles.content}>{renderContent()}</View>
        </View>
      </View>

      <Modal visible={showPaywall} animationType="slide" transparent={false} onRequestClose={() => setShowPaywall(false)}>
        <PaywallScreen onClose={() => setShowPaywall(false)} />
      </Modal>
    </LinearGradient>
  );
};

// No sign-in gate: the app works locally; signing in (Settings or SyncPrompt)
// only adds sync across devices and the free trial.
const AuthGate: React.FC = () => {
  const { initializing } = useAuth();
  if (initializing) return null;
  return <Shell />;
};

// Data from the old address must be in place before DataProvider reads storage.
const migration = migrateFromOldDomain();

export default function App() {
  const [ready, setReady] = useState(false);
  useEffect(() => { migration.then(() => setReady(true)); }, []);
  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <LanguageProvider>
        <DataProvider>
          <DialogProvider>
            <AuthProvider>
              <SubscriptionProvider>
                <SyncProvider>
                  <AuthGate />
                </SyncProvider>
              </SubscriptionProvider>
            </AuthProvider>
          </DialogProvider>
        </DataProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}

// Пункт бокового меню. Как на телефоне: когда пункт становится активным (или по
// повторному щелчку), значок делает оборот вокруг вертикальной оси. При наведении
// мыши значок чуть подрастает и отодвигается вправо.
const SidebarItem: React.FC<{
  icon: string;
  label: string;
  active: boolean;
  theme: any;
  onPress: () => void;
}> = ({ icon, label, active, theme, onPress }) => {
  const spin = React.useRef(new Animated.Value(0)).current;
  const hover = React.useRef(new Animated.Value(0)).current;

  const runSpin = React.useCallback(() => {
    spin.stopAnimation();
    spin.setValue(0);
    Animated.timing(spin, {
      toValue: 1,
      duration: 780,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false, // в вебе нативного драйвера нет
    }).start();
  }, [spin]);

  const wasActive = React.useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) runSpin();
    wasActive.current = active;
  }, [active, runSpin]);

  const setHover = (to: number) =>
    Animated.timing(hover, { toValue: to, duration: 160, useNativeDriver: false }).start();

  return (
    <Pressable
      onPress={() => { if (active) runSpin(); onPress(); }}
      onHoverIn={() => setHover(1)}
      onHoverOut={() => setHover(0)}
      style={[styles.navItem, active && { backgroundColor: UI_THEME.colors.cyanGlass }]}
    >
      <Animated.View
        style={{
          transform: [
            { perspective: 400 },
            { translateX: hover.interpolate({ inputRange: [0, 1], outputRange: [0, 3] }) },
            { scale: hover.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] }) },
            { rotateY: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) },
          ],
        }}
      >
        <Ionicons name={icon as any} size={24} color={active ? theme.primary : theme.iconInactive} />
      </Animated.View>
      <Text style={[styles.navLabel, { color: active ? theme.primary : theme.text }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  layout: { flex: 1, flexDirection: 'row' },
  sidebar: {
    width: 260,
    paddingTop: 24,
    paddingHorizontal: 12,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: 'rgba(0,0,0,0.08)',
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, marginBottom: 24 },
  brandLogo: { width: 40, height: 40, borderRadius: 9 },
  brandText: { fontSize: 22, fontWeight: '700' },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginBottom: 4,
  },
  navLabel: { fontSize: 17, fontWeight: '600', flexShrink: 1 },
  main: { flex: 1 },
  header: {
    paddingHorizontal: 40,
    paddingVertical: 24,
  },
  headerTitle: { fontSize: 30, fontWeight: '700' },
  content: { flex: 1 },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  placeholderTitle: { fontSize: 28, fontWeight: '700' },
  placeholderSub: { fontSize: 18 },
});
