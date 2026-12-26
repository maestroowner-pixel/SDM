// app/index.tsx
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { SubscriptionService } from '../services/subscriptionService';
import Constants from 'expo-constants';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { 
  StyleSheet, 
  View, 
  Text, 
  TouchableOpacity, 
  ScrollView,
  FlatList,
  Dimensions, 
  Animated, 
  Easing, 
  Modal 
} from 'react-native';
import { 
  GestureHandlerRootView, 
  PanGestureHandler, 
  State,
  HandlerStateChangeEvent,
  PanGestureHandlerEventPayload
} from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

// Нативное управление сплеш-скрином
import * as SplashScreenNative from 'expo-splash-screen';

import { cleanupRemovedMpc } from '../utils/legacyMpcCleanup';
import { t } from '../utils/i18n';
import { useTablet } from '../hooks/useTablet';
import { DataProvider, useData } from '../contexts/DataContext';
import { LanguageProvider } from '../contexts/LanguageContext';
import { AuthProvider } from '../contexts/AuthContext';
import { SyncProvider } from '../contexts/SyncContext';
import { DialogProvider } from '../contexts/DialogContext';
import { SampleDataBanner } from '../components/SampleDataBanner';
import { SyncPrompt } from '../components/SyncPrompt';
import { UpdatePrompt } from '../components/UpdatePrompt';
import { WhatsNew } from '../components/WhatsNew';

// Удерживаем заставку до команды
SplashScreenNative.preventAutoHideAsync().catch(() => {});

const rgba = (hex: string, alpha: number): string => {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

export const UI_THEME = {
  colors: {
    cyanAccent: '#00BFFF',
    cyanGlass: rgba('#00BFFF', 0.15),
    light: {
      primary: '#1565C0',
      background: ['#F0F7FF', '#E1EFFD', '#D0E7FC'],
      headerBg: rgba('#E1EFFD', 0.95),
      headerGradient: [rgba('#E1EFFD', 0.95), rgba('#E1EFFD', 0.85)],
      text: '#1A3A5C',
      textSecondary: '#6B9CC8',
      iconInactive: '#6B9CC8',
      card: rgba('#FFFFFF', 0.5),
      navBg: rgba('#E1EFFD', 0.95),
      // «Стеклянные» шапка и нижняя панель
      glassHeader: [rgba('#FFFFFF', 0.92), rgba('#E1EFFD', 0.86)],
      glassNav: [rgba('#E1EFFD', 0.86), rgba('#FFFFFF', 0.92)],
      glassSheen: [rgba('#FFFFFF', 0.7), rgba('#FFFFFF', 0)],
      glassBorder: rgba('#FFFFFF', 0.95),
      glassShadow: rgba('#1565C0', 0.18),
    },
    dark: {
      primary: '#00BFFF',
      background: ['#0a1628', '#1a2a4a', '#0d1a2d'],
      headerBg: rgba('#1a2a4a', 0.95),
      headerGradient: [rgba('#1a2a4a', 0.95), rgba('#1a2a4a', 0.85)],
      text: '#FFFFFF',
      textSecondary: '#556B8D',
      iconInactive: '#556B8D',
      card: rgba('#1a2a4a', 0.4),
      navBg: rgba('#1a2a4a', 0.95),
      glassHeader: [rgba('#2E4470', 0.94), rgba('#1a2a4a', 0.88)],
      glassNav: [rgba('#1a2a4a', 0.88), rgba('#2E4470', 0.94)],
      glassSheen: [rgba('#FFFFFF', 0.12), rgba('#FFFFFF', 0)],
      glassBorder: rgba('#FFFFFF', 0.14),
      glassShadow: rgba('#000000', 0.45),
    }
  }
};

import { DocumentsScreen } from '../screens/DocumentsScreen';
import { SeaServiceScreen } from '../screens/SeaServiceScreen';
import { PersonalScreen } from '../screens/PersonalScreen';
import { BiometricsScreen } from '../screens/BiometricsScreen';
import { EducationScreen } from '../screens/EducationScreen';
import { NextOfKinScreen } from '../screens/NextOfKinScreen';
import { NotesScreen } from '../screens/NotesScreen';
import { QRScreen } from '../screens/QRScreen';
import { CVScreen } from '../screens/CVScreen';
import { ScansScreen } from '../screens/ScansScreen';
import { SettingsScreen }  from '../screens/SettingsScreen';
import DPScreen from '../screens/DPScreen';
import CraneScreen from '../screens/CraneScreen';
import PaywallScreen from '../screens/PaywallScreen';
import { SplashScreen } from '../screens/SplashScreen';
import * as Application from 'expo-application';

// Тест-экран виден в dev/preview сборках (по нативному package id — не зависит от
// кеша JS-бандла и того, какой .env подхватился при сборке), в Metro-dev, либо если
// явно включён через extra.enableTestingScreen. В production (package без суффикса) — скрыт.
const __appId = Application.applicationId || '';
const isTestVisible =
  __DEV__ ||
  __appId.endsWith('.development') ||
  __appId.endsWith('.preview') ||
  Constants.expoConfig?.extra?.enableTestingScreen === true;
const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SWIPE_THRESHOLD = 50;
const ICON_SIZE = 26;
const VISIBLE_COUNT = 7; 

let TestingScreen: React.FC<any> = () => null;
if (isTestVisible) {
  TestingScreen = require('../screens/TestingScreen').TestingScreen;
}

type TabType = 'personal' | 'documents' | 'seaService' | 'biometrics' | 'education' | 'nextOfKin' | 'notes' | 'qr' | 'cv' | 'scans' | 'settings' | 'test' | 'dp' | 'crane';

const allTabs: { id: TabType; icon: string; label: string }[] = [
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
  { id: 'dp',         icon: 'compass',         label: 'DP Log' },
  { id: 'crane',      icon: 'construct',       label: 'Crane Log' },
  { id: 'test',       icon: 'flask',           label: 'Test' },
  { id: 'settings',   icon: 'settings',        label: 'settings.title' },
];


const NAV_ITEM_WIDTH = Math.floor(SCREEN_WIDTH / VISIBLE_COUNT);

type NavCarouselProps = {
  tabs: { id: TabType; icon: string; label: string }[];
  activeTab: TabType;
  onTabPress: (id: TabType) => void;
  theme: typeof UI_THEME.colors.dark;
};

// Иконка вкладки; активная — в светящейся стеклянной «капсуле».
// spin (0→1) крутит саму иконку на 360° вокруг вертикальной оси.
const NavIcon: React.FC<{ icon: string; isActive: boolean; theme: typeof UI_THEME.colors.dark; spin?: Animated.Value }> = ({ icon, isActive, theme, spin }) => (
  <View
    style={[
      styles.navPill,
      isActive && {
        backgroundColor: rgba(theme.primary, 0.16),
        borderColor: rgba(theme.primary, 0.4),
        boxShadow: `0 0 12px ${rgba(theme.primary, 0.35)}`,
      },
    ]}
  >
    <Animated.View
      style={spin ? {
        transform: [
          { perspective: 400 },
          { rotateY: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) },
        ],
      } : undefined}
    >
      <Ionicons name={icon as any} size={ICON_SIZE} color={isActive ? theme.primary : theme.iconInactive} />
    </Animated.View>
  </View>
);

// Кнопка вкладки: иконка делает полный оборот вокруг вертикальной оси,
// когда вкладка становится активной (нажатие или свайп экрана) и при повторном нажатии
const NavButton: React.FC<{
  icon: string;
  isActive: boolean;
  theme: typeof UI_THEME.colors.dark;
  onPress: () => void;
  style: any;
}> = ({ icon, isActive, theme, onPress, style }) => {
  const spin = useRef(new Animated.Value(0)).current;
  const runSpin = useCallback(() => {
    spin.stopAnimation();
    spin.setValue(0);
    Animated.timing(spin, {
      toValue: 1,
      duration: 780,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [spin]);

  // Стала активной — крутимся. Начальное значение = isActive, чтобы кнопка,
  // заново смонтированная списком, не крутилась сама по себе
  const wasActive = useRef(isActive);
  useEffect(() => {
    if (isActive && !wasActive.current) runSpin();
    wasActive.current = isActive;
  }, [isActive, runSpin]);

  const handlePress = () => {
    if (isActive) runSpin(); // уже активная — эффект не сработает, крутим сами
    onPress();
  };
  return (
    <TouchableOpacity style={style} onPress={handlePress} activeOpacity={0.6}>
      <NavIcon icon={icon} isActive={isActive} theme={theme} spin={spin} />
    </TouchableOpacity>
  );
};

// Карусель вкладок (телефон): список повторён 3 раза, чтобы листать по кругу.
// Активная вкладка всегда подъезжает в центр панели; при свободном листании
// кнопки «защёлкиваются» так, чтобы одна из них стояла ровно по центру.
const NavCarousel: React.FC<NavCarouselProps> = ({ tabs, activeTab, onTabPress, theme }) => {
  const flatListRef = useRef<FlatList>(null);
  const REPEAT = 3;
  const repeated = React.useMemo(
    () => Array.from({ length: REPEAT }, () => tabs).flat(),
    [tabs]
  );
  const [listWidth, setListWidth] = useState(SCREEN_WIDTH);
  const offsetRef = useRef(0);
  const band = tabs.length * NAV_ITEM_WIDTH;           // ширина одной копии списка
  const sidePad = (listWidth - NAV_ITEM_WIDTH) / 2;    // отступ, при котором кнопка стоит по центру

  const offsetForIndex = useCallback(
    (index: number) => index * NAV_ITEM_WIDTH - sidePad,
    [sidePad]
  );

  // Ставит активную вкладку в центр: из трёх её копий берётся ближайшая к текущему центру
  const centerActive = useCallback((animated: boolean) => {
    const tabIndex = tabs.findIndex(t => t.id === activeTab);
    if (tabIndex < 0) return;
    const centerIndex = (offsetRef.current + sidePad) / NAV_ITEM_WIDTH;
    let best = tabs.length + tabIndex;
    for (let k = 0; k < REPEAT; k++) {
      const idx = k * tabs.length + tabIndex;
      if (Math.abs(idx - centerIndex) < Math.abs(best - centerIndex)) best = idx;
    }
    const offset = offsetForIndex(best);
    offsetRef.current = offset;
    flatListRef.current?.scrollToOffset({ offset, animated });
  }, [tabs, activeTab, sidePad, offsetForIndex]);

  // Первый показ и смена набора вкладок — без анимации, в средней копии
  const initialised = useRef(false);
  useEffect(() => {
    const tabIndex = Math.max(0, tabs.findIndex(t => t.id === activeTab));
    const offset = offsetForIndex(tabs.length + tabIndex);
    offsetRef.current = offset;
    flatListRef.current?.scrollToOffset({ offset, animated: false });
    initialised.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs.length, listWidth]);

  // Смена активной вкладки (нажатие, свайп по экрану) — плавно в центр
  useEffect(() => {
    if (initialised.current) centerActive(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // Ушли далеко в крайнюю копию — незаметно переносимся на ту же картинку в средней
  const normalize = useCallback((x: number) => {
    let next = x;
    if (x < band * 0.5) next = x + band;
    else if (x > band * 1.5) next = x - band;
    if (next !== x) {
      offsetRef.current = next;
      flatListRef.current?.scrollToOffset({ offset: next, animated: false });
    }
  }, [band]);

  const onScroll = useCallback(({ nativeEvent }: any) => {
    offsetRef.current = nativeEvent.contentOffset.x;
  }, []);

  const onScrollEndDrag = useCallback(({ nativeEvent }: any) => {
    // Без инерции onMomentumScrollEnd не придёт — нормализуем сразу
    if (Math.abs(nativeEvent.velocity?.x ?? 0) < 0.05) normalize(nativeEvent.contentOffset.x);
  }, [normalize]);

  const onMomentumScrollEnd = useCallback(({ nativeEvent }: any) => {
    normalize(nativeEvent.contentOffset.x);
  }, [normalize]);

  const snapOffsets = React.useMemo(
    () => repeated.map((_, i) => offsetForIndex(i)),
    [repeated, offsetForIndex]
  );

  const renderItem = ({ item }: { item: (typeof tabs)[0]; index: number }) => {
    const isActive = activeTab === item.id;
    return (
      <NavButton
        style={[styles.navPhoneItem, { width: NAV_ITEM_WIDTH }]}
        onPress={() => onTabPress(item.id)}
        icon={item.icon}
        isActive={isActive}
        theme={theme}
      />
    );
  };

  return (
    <FlatList
      ref={flatListRef}
      data={repeated}
      renderItem={renderItem}
      keyExtractor={(item, index) => `${item.id}-${index}`}
      extraData={activeTab}
      horizontal
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={16}
      onScroll={onScroll}
      onScrollEndDrag={onScrollEndDrag}
      onMomentumScrollEnd={onMomentumScrollEnd}
      snapToOffsets={snapOffsets}
      decelerationRate="fast"
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - listWidth) > 1) setListWidth(w);
      }}
      getItemLayout={(_, index) => ({
        length: NAV_ITEM_WIDTH,
        offset: NAV_ITEM_WIDTH * index,
        index,
      })}
      contentOffset={{ x: offsetForIndex(tabs.length + Math.max(0, tabs.findIndex(t => t.id === activeTab))), y: 0 }}
      style={styles.navPhoneRow}
    />
  );
};
const MainApp: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabType>('personal');
  const setActiveTabSafe = (tab: TabType) => { setActiveTab(tab); };
  
  const [showSplash, setShowSplash] = useState(true);
  const [showPaywall, setShowPaywall] = useState(false);
  const [isReady, setIsReady] = useState(false);
  
  const { state } = useData();
  const insets = useSafeAreaInsets();

  const isDark = state.theme === 'dark';
  const isTablet = useTablet();

  const tabs = React.useMemo(() => {
    let result = isTestVisible ? allTabs : allTabs.filter(t => t.id !== 'test');
    if (!state.showDPScreen)  result = result.filter(t => t.id !== 'dp');
    if (!state.showCraneScreen) result = result.filter(t => t.id !== 'crane');
    return result;
  }, [state.showDPScreen, state.showCraneScreen]);

  React.useEffect(() => {
    if (!tabs.find(t => t.id === activeTab)) setActiveTabSafe('personal');
  }, [tabs]);

  const theme = isDark ? UI_THEME.colors.dark : UI_THEME.colors.light;
  const accent = UI_THEME.colors.cyanAccent;

  const fadeAnim   = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const [swipeEnabled, setSwipeEnabled] = useState(true);
  const swipeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const disableSwipeTemporarily = () => {
    setSwipeEnabled(false);
    if (swipeTimer.current) clearTimeout(swipeTimer.current);
    swipeTimer.current = setTimeout(() => setSwipeEnabled(true), 700);
  };

  useEffect(() => {
    async function prepare() {
      const startTime = Date.now();
      cleanupRemovedMpc(); // сама ловит ошибки, ждать не нужно
      try {
        await SubscriptionService.initialize();
      } catch (e) {
        console.warn(e);
      } finally {
        // Нативный splash висит минимум 3 секунды
        const elapsed = Date.now() - startTime;
        const remaining = Math.max(0, 3000 - elapsed);
        if (remaining > 0) await new Promise(r => setTimeout(r, remaining));
        setIsReady(true);
      }
    }
    prepare();
  }, []);

  // ТА САМАЯ ФУНКЦИЯ, КОТОРАЯ СКРЫВАЕТ СПЛЕШ
  const onLayoutRootView = useCallback(async () => {
    if (isReady && !showSplash) {
      // Скрываем нативный splash только когда загружен и кастомный сплеш, и данные
      await SplashScreenNative.hideAsync().catch(() => {});
    }
  }, [isReady, showSplash]);

  // Пока данные грузятся, SplashScreen показывает только кубик — точную копию
  // нативной заставки, поэтому нативную можно снять сразу, без пустого кадра.
  // Дерево не меняется между «грузится» и «готово», картинка не перемонтируется.
  if (!isReady || showSplash) {
    return (
      <View style={{ flex: 1, backgroundColor: '#0a1628' }}>
        <SplashScreen
          ready={isReady}
          onReady={() => SplashScreenNative.hideAsync().catch(() => {})}
          onFinish={() => setShowSplash(false)}
        />
      </View>
    );
  }

  const getTabTitle = () => {
    const tab = tabs.find(t => t.id === activeTab);
    return tab?.id === 'test' ? 'Test' : t(tab?.label || 'personal.title');
  };

  const animateTransition = (slideDirection: number) => {
    Animated.sequence([
      Animated.parallel([
        Animated.timing(fadeAnim,   { toValue: 0,  duration: 150, useNativeDriver: true }),
        Animated.timing(translateX, { toValue: slideDirection, duration: 150, useNativeDriver: true }),
      ]),
      Animated.parallel([
        Animated.timing(fadeAnim,   { toValue: 1, duration: 200, useNativeDriver: true }),
        Animated.timing(translateX, { toValue: 0, duration: 200, useNativeDriver: true }),
      ]),
    ]).start();
  };

  const handleTabPress = (tabId: TabType) => {
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0.6, duration: 100, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1,   duration: 150, useNativeDriver: true }),
    ]).start();
    setActiveTabSafe(tabId);
  };

  const navigateToTab = (direction: 'next' | 'prev') => {
    const currentIndex = tabs.findIndex(t => t.id === activeTab);
    const newIndex = direction === 'next'
      ? (currentIndex + 1) % tabs.length
      : (currentIndex - 1 + tabs.length) % tabs.length;
    animateTransition(direction === 'next' ? -50 : 50);
    setActiveTabSafe(tabs[newIndex].id);
  };

  const onGestureEvent = ({ nativeEvent }: HandlerStateChangeEvent<PanGestureHandlerEventPayload>) => {
    if (nativeEvent.state === State.END) {
      const { translationX: tx, velocityX: vx } = nativeEvent;
      if (tx > SWIPE_THRESHOLD || vx > 500)  navigateToTab('prev');
      else if (tx < -SWIPE_THRESHOLD || vx < -500) navigateToTab('next');
    }
  };

  const renderContent = () => {
    const screenProps: any = { theme, accent, onOpenPaywall: () => setShowPaywall(true) };
    switch (activeTab) {
      case 'personal':   return <PersonalScreen   {...screenProps} />;
      case 'documents':  return <DocumentsScreen  {...screenProps} />;
      case 'seaService': return <SeaServiceScreen {...screenProps} />;
      case 'biometrics': return <BiometricsScreen {...screenProps} />;
      case 'education':  return <EducationScreen  {...screenProps} />;
      case 'nextOfKin':  return <NextOfKinScreen  {...screenProps} />;
      case 'notes':      return <NotesScreen      {...screenProps} />;
      case 'qr':         return <QRScreen         {...screenProps} />;
      case 'cv':         return <CVScreen         {...screenProps} onDisableSwipe={disableSwipeTemporarily} />;
      case 'scans':      return <ScansScreen />;
      case 'dp':         return <DPScreen />;
      case 'crane':      return <CraneScreen />;
      case 'test':       return isTestVisible ? <TestingScreen {...screenProps} /> : null;
      case 'settings':   return <SettingsScreen   {...screenProps} />;
      default:           return <PersonalScreen   {...screenProps} />;
    }
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }} onLayout={onLayoutRootView}>
      <LinearGradient colors={theme.background as any} style={styles.container}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        
        <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
          <LinearGradient
            colors={theme.glassHeader as any}
            style={[styles.headerGradient, styles.glassHeaderEdge, {
              borderColor: theme.glassBorder,
              boxShadow: `0 6px 18px ${theme.glassShadow}`,
            }]}
          >
            <LinearGradient
              colors={theme.glassSheen as any}
              style={styles.glassSheen}
              pointerEvents="none"
            />
            <View style={isTablet ? styles.headerContentTablet : undefined}>
              <Animated.Text style={[styles.headerTitle, { color: theme.text, opacity: fadeAnim }]}>
                {getTabTitle()}
              </Animated.Text>
            </View>
          </LinearGradient>
        </View>

        <SampleDataBanner />
        <SyncPrompt />
        <UpdatePrompt />
        <WhatsNew />

        <PanGestureHandler
          onHandlerStateChange={onGestureEvent}
          activeOffsetX={[-30, 30]}
          failOffsetY={[-15, 15]}
          enabled={swipeEnabled}
        >
          <Animated.View style={[styles.content, { opacity: fadeAnim, transform: [{ translateX }] }]}>
            {renderContent()}
          </Animated.View>
        </PanGestureHandler>

        <View style={styles.bottomNav}>
          <LinearGradient
            colors={theme.glassNav as any}
            style={[
              styles.navContainerBackground,
              styles.glassNavEdge,
              {
                borderColor: theme.glassBorder,
                boxShadow: `0 -6px 18px ${theme.glassShadow}`,
                paddingBottom: insets.bottom || 12,
              },
            ]}
          >
            <LinearGradient
              colors={theme.glassSheen as any}
              style={styles.glassSheen}
              pointerEvents="none"
            />
            {isTablet ? (
              <View style={styles.navTabletRow}>
                {tabs.map((tab) => (
                  <NavButton
                    key={tab.id}
                    onPress={() => handleTabPress(tab.id)}
                    style={styles.navItemTablet}
                    icon={tab.icon}
                    isActive={activeTab === tab.id}
                    theme={theme}
                  />
                ))}
              </View>
            ) : (
              <NavCarousel
                tabs={tabs}
                activeTab={activeTab}
                onTabPress={handleTabPress}
                theme={theme}
              />
            )}
          </LinearGradient>
        </View>

        <Modal
          visible={showPaywall}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setShowPaywall(false)}
        >
          <PaywallScreen onClose={() => setShowPaywall(false)} />
        </Modal>
      </LinearGradient>
    </GestureHandlerRootView>
  );
};

export default function Index() {
  return (
    <SafeAreaProvider>
      <LanguageProvider>
        <DataProvider>
          <DialogProvider>
            <AuthProvider>
              <SyncProvider>
                <MainApp />
              </SyncProvider>
            </AuthProvider>
          </DialogProvider>
        </DataProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container:    { flex: 1 },
  header:       { zIndex: 10 },
  headerGradient: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  headerTitle:  { fontSize: 22, fontWeight: '700' },
  headerContentTablet: { maxWidth: 800, alignSelf: 'center', width: '100%' },
  content:      { flex: 1 },
  bottomNav:    { zIndex: 10 },
  navContainerBackground: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 8,
  },
  navTabletRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly', 
    width: '100%',
    paddingHorizontal: 8,
  },
  navItemTablet: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    minWidth: 44,
  },
  navPhoneRow: {
    width: '100%',
  },
  navPhoneItem: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  navPhoneItemCenter: {},
  // Стеклянная кромка: светлая обводка, у шапки — снизу, у панели — сверху
  glassHeaderEdge: {
    borderWidth: StyleSheet.hairlineWidth,
    borderTopWidth: 0,
    overflow: 'hidden',
  },
  glassNavEdge: {
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    overflow: 'hidden',
  },
  // Блик в верхней половине стекла
  glassSheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '55%',
  },
  navPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  activeIndicator: {
    marginTop: 4,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
});