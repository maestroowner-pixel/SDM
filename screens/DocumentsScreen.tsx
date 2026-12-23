// screens/DocumentsScreen.tsx
import React, { useState, useEffect, useRef } from 'react';
import { 
  StyleSheet, View, Text, ScrollView, TouchableOpacity, TextInput, 
  Alert, Modal, ImageBackground, Platform, KeyboardAvoidingView, Animated, Share
} from 'react-native';
import { GlassFill, glassEdge } from '../components/GlassFill';
import { DialogHost } from '../contexts/DialogContext';
import { alertMsg, confirmAsync, chooseAsync } from '../utils/dialog';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadFileMap } from '../utils/fileUri';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Application from 'expo-application';
import { captureScanToPdf, loadStandaloneScans, copyScanInto, captureScanImage, buildPdfFromImages, docFileName, uniqueDest } from '../utils/scanUtils';
import { ocrSupported, recogniseLines, parseDocText, DocGuess } from '../utils/docOcr';
import { useImageCropper } from '../components/ImageCropModal';
import { ScanPickerModal } from '../components/ScanPickerModal';
import { useData, Document } from '../contexts/DataContext';
import SimpleDatePicker from '../components/SimpleDatePicker';
import { t } from '../utils/i18n';
import { useSubscription } from '../hooks/useSubscription';
import { useTablet } from '../hooks/useTablet'; // ← ДОБАВЛЕНО

const GHOST_SPERMWHALE_BG = require('../assets/images/ghost-spermwhale.png');

const CATEGORIES = [
  'Passport',
  "Seaman's Book",
  'Diplomas',
  'Medical Certificates',
  'STCW Certificates',
  'Offshore Certifications',
  'National Endorsements',
  'Other'
];

const getCategoryTranslation = (englishName: string): string => {
  const categoryMap: { [key: string]: string } = {
    'Passport': 'passport',
    "Seaman's Book": 'seamansBook',
    'Diplomas': 'diplomas',
    'Medical Certificates': 'medical',
    'STCW Certificates': 'stcw',
    'Offshore Certifications': 'offshore',
    'National Endorsements': 'national',
    'Other': 'other',
    'Uncategorized': 'uncategorized'
  };
  const key = categoryMap[englishName] || 'other';
  return t(`documents.categories.${key}`);
};

// Интерфейс для прикрепленных файлов
interface AttachedFile {
  fileName: string;
  uri: string;
  size: number;
  uploadDate: string;
}

interface DocumentsScreenProps {
  onOpenPaywall?: () => void;
}

// Компонент кнопки с glow-анимацией
const GlowButton: React.FC<{ onPress: () => void; isDark: boolean }> = ({ onPress, isDark }) => {
  const glowAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(glowAnim, {
          toValue: 1,
          duration: 1500,
          useNativeDriver: true,
        }),
        Animated.timing(glowAnim, {
          toValue: 0,
          duration: 1500,
          useNativeDriver: true,
        }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, []);

  const glowOpacity = glowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.3, 1],
  });

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8}>
      <Animated.View style={[styles.glowButtonContainer, { opacity: glowOpacity }]}>
        <View style={styles.glowButton}>
          <Ionicons name="attach" size={24} color="#00ffff" />
        </View>
      </Animated.View>
    </TouchableOpacity>
  );
};

export const DocumentsScreen: React.FC<DocumentsScreenProps> = ({ onOpenPaywall }) => {
  const { isPremium } = useSubscription();
  const { state, addDocument, updateDocument, deleteDocument } = useData();
  const isTablet = useTablet(); // ← ДОБАВЛЕНО
  const insets = useSafeAreaInsets();

  const [showModal, setShowModal] = useState(false);
  const [editingDoc, setEditingDoc] = useState<Document | null>(null);
  const [isViewMode, setIsViewMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<'type' | 'date'>('date');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  // «Expiring Soon»: documents running out within the chosen months (expired
  // ones included), soonest first — to check papers against a contract ahead.
  const [expiringOn, setExpiringOn] = useState(false);
  const [expiringMonths, setExpiringMonths] = useState(6);
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  // Fields filled by "Scan to fill": the seafarer confirms them before the document is saved.
  const [scanKeys, setScanKeys] = useState<string[]>([]);
  const [scanPickerItems, setScanPickerItems] = useState<AttachedFile[] | null>(null);
  const { cropImage, cropElement } = useImageCropper();
  const [documentAttachments, setDocumentAttachments] = useState<{ [key: string]: AttachedFile[] }>({});
  const isDark = state.theme === 'dark';

  // Создание директории для хранения сканов
  const SCANS_DIR = `${FileSystem.documentDirectory}scans/`;

  useEffect(() => {
    initializeScansDirectory();
    loadDocumentAttachments();
  }, []);

  const initializeScansDirectory = async () => {
    try {
      const dirInfo = await FileSystem.getInfoAsync(SCANS_DIR);
      if (!dirInfo.exists) {
        await FileSystem.makeDirectoryAsync(SCANS_DIR, { intermediates: true });
      }
    } catch (error) {
      console.error('Failed to create scans directory:', error);
    }
  };

  const loadDocumentAttachments = async () => {
    try {
      const map = await loadFileMap<{ [key: string]: AttachedFile[] }>('document_attachments');
      if (map) setDocumentAttachments(map);
    } catch (error) {
      console.error('Failed to load attachments:', error);
    }
  };

  const saveDocumentAttachments = async (attachments: { [key: string]: AttachedFile[] }) => {
    try {
      await AsyncStorage.setItem('document_attachments', JSON.stringify(attachments));
    } catch (error) {
      console.error('Failed to save attachments:', error);
    }
  };

  // Загружаем сохранённый режим сортировки при монтировании
  useEffect(() => {
    const loadSortMode = async () => {
      try {
        const savedSortMode = await AsyncStorage.getItem('documents_sort_mode');
        if (savedSortMode === 'type' || savedSortMode === 'date') {
          setSortMode(savedSortMode);
        }
      } catch (error) {
        console.log('Failed to load sort mode:', error);
      }
    };
    loadSortMode();
  }, []);

  // Сохраняем режим сортировки при изменении
  const handleSortModeChange = async () => {
    const newMode = sortMode === 'type' ? 'date' : 'type';
    setSortMode(newMode);
    try {
      await AsyncStorage.setItem('documents_sort_mode', newMode);
    } catch (error) {
      console.log('Failed to save sort mode:', error);
    }
  };

  const [formData, setFormData] = useState({
    category: '',
    name: '',
    number: '',
    issueDate: '',
    expiryDate: '',
    noExpiryDate: false,
    issuePlace: '',
    notes: '',
  });

  const resetForm = () => {
    setScanKeys([]);
    setFormData({
      category: '',
      name: '',
      number: '',
      issueDate: '',
      expiryDate: '',
      noExpiryDate: false,
      issuePlace: '',
      notes: '',
    });
    setEditingDoc(null);
    setAttachedFiles([]);
    setIsViewMode(false);
  };

  const handleAdd = () => {
    if (!isPremium && state.documents.length >= 5) {
      if (onOpenPaywall) {
        onOpenPaywall();
      } else {
        alertMsg(t('common.unlimitedOnly'), "Please upgrade to Unlimited to add more documents.");
      }
      return;
    }
    resetForm();
    setIsViewMode(false);
    setShowModal(true);
  };

  const handleView = (doc: Document) => {
    setScanKeys([]);
    setEditingDoc(doc);
    setFormData({
      category: doc.category,
      name: doc.name,
      number: doc.number,
      issueDate: doc.issueDate,
      expiryDate: doc.expiryDate,
      noExpiryDate: doc.noExpiryDate || false,
      issuePlace: doc.issuePlace,
      notes: doc.notes,
    });
    // Загружаем прикрепленные файлы
    if (documentAttachments[doc.id]) {
      setAttachedFiles(documentAttachments[doc.id]);
    }
    setIsViewMode(true);
    setShowModal(true);
  };

  const handleEdit = (doc: Document) => {
    setScanKeys([]);
    setEditingDoc(doc);
    setFormData({
      category: doc.category,
      name: doc.name,
      number: doc.number,
      issueDate: doc.issueDate,
      expiryDate: doc.expiryDate,
      noExpiryDate: doc.noExpiryDate || false,
      issuePlace: doc.issuePlace,
      notes: doc.notes,
    });
    // Загружаем прикрепленные файлы для редактируемого документа
    if (documentAttachments[doc.id]) {
      setAttachedFiles(documentAttachments[doc.id]);
    }
    setIsViewMode(false);
    setShowModal(true);
  };

  const handleDelete = async (id: string) => {
    const ok = await confirmAsync(t('documents.alerts.deleteTitle'), t('documents.alerts.deleteMessage'), {
      confirmText: t('common.delete'),
      destructive: true,
    });
    if (!ok) return;

    // Удаляем прикрепленные файлы
    if (documentAttachments[id]) {
      for (const file of documentAttachments[id]) {
        try {
          await FileSystem.deleteAsync(file.uri, { idempotent: true });
        } catch (error) {
          console.error('Failed to delete file:', error);
        }
      }
      const newAttachments = { ...documentAttachments };
      delete newAttachments[id];
      setDocumentAttachments(newAttachments);
      await saveDocumentAttachments(newAttachments);
    }
    deleteDocument(id);
  };

  const handleSave = async () => {
    if (!formData.name || !formData.category) {
      alertMsg(t('common.error'), t('documents.alerts.requiredFields'));
      return;
    }

    // Fields read from a photo are a guess: the seafarer confirms them before saving.
    if (scanKeys.length) {
      const showDate = (iso: string) => (iso ? iso.split('-').reverse().join('.') : '—');
      const rows: string[] = [];
      if (scanKeys.includes('category')) rows.push(`${t('documents.form.category')}: ${getCategoryTranslation(formData.category)}`);
      if (scanKeys.includes('name')) rows.push(`${t('documents.form.documentName')}: ${formData.name || '—'}`);
      if (scanKeys.includes('number')) rows.push(`${t('documents.form.documentNumber')}: ${formData.number || '—'}`);
      if (scanKeys.includes('issueDate')) rows.push(`${t('documents.form.issueDate')}: ${showDate(formData.issueDate)}`);
      if (scanKeys.includes('expiryDate') || scanKeys.includes('noExpiryDate')) {
        rows.push(`${t('documents.form.expiryDate')}: ${formData.noExpiryDate ? t('documents.form.noExpiryDate') : showDate(formData.expiryDate)}`);
      }
      const ok = await confirmAsync(
        t('documents.scanFill.confirmTitle'),
        `${t('documents.scanFill.confirmText')}\n\n• ${rows.join('\n• ')}`,
        { confirmText: t('documents.scanFill.confirmOk'), cancelText: t('documents.scanFill.confirmBack') }
      );
      if (!ok) return;
      setScanKeys([]);
    }
    
    const docId = editingDoc?.id || Date.now().toString();
    const docData = { id: docId, ...formData };
    
    // Сохраняем прикрепленные файлы
    if (attachedFiles.length > 0) {
      const newAttachments = { ...documentAttachments, [docId]: attachedFiles };
      setDocumentAttachments(newAttachments);
      await saveDocumentAttachments(newAttachments);
    }
    
    if (editingDoc) { 
      await updateDocument(docData); 
    } else { 
      await addDocument(docData); 
    }
    
    setShowModal(false);
    resetForm();
  };

  // Логичное имя файла под документ: <Имя>_<СрокДействия>_<N>.pdf
  const buildAttachName = () =>
    docFileName(formData.name, formData.expiryDate, formData.noExpiryDate);

  // Меню прикрепления: из моих сканов / из файлов телефона / снять камерой
  const openAttachMenu = async () => {
    const choice = await chooseAsync(t('attach.title'), undefined, [
      { text: t('attach.fromScans'), value: 'scans', style: 'primary' },
      { text: t('attach.fromFiles'), value: 'files', style: 'primary' },
      { text: t('attach.camera'), value: 'camera', style: 'primary' },
      { text: t('common.cancel'), value: 'cancel', style: 'ghost' },
    ]);
    if (choice === 'scans') openMyScans();
    else if (choice === 'files') handleAttachFile();
    else if (choice === 'camera') handleCameraAttach();
  };

  const openMyScans = async () => {
    const scans = await loadStandaloneScans();
    if (scans.length === 0) { alertMsg(t('attach.title'), t('attach.noScans')); return; }
    setScanPickerItems(scans);
  };

  const onScanSelected = async (scan: AttachedFile) => {
    setScanPickerItems(null);
    try {
      const f = await copyScanInto(SCANS_DIR, scan, buildAttachName());
      setAttachedFiles(prev => [...prev, f]);
    } catch (error) {
      console.error('Attach scan failed:', error);
      alertMsg(t('common.error'), t('attach.attachFailed'));
    }
  };

  const handleCameraAttach = async () => {
    try {
      const f = await captureScanToPdf(SCANS_DIR, buildAttachName(), cropImage);
      if (f) setAttachedFiles(prev => [...prev, f]);
    } catch (error: any) {
      if (error?.message === 'camera-permission-denied') {
        alertMsg(t('common.error'), t('scans.cameraPermissionDenied'));
      } else {
        console.error('Camera attach failed:', error);
        alertMsg(t('common.error'), t('attach.attachFailed'));
      }
    }
  };

  // Scan → fill: one photo fills the empty fields (on-device OCR) and is attached as PDF.
  const [scanFilling, setScanFilling] = useState(false);
  const handleScanFill = async () => {
    let img;
    try {
      img = await captureScanImage(cropImage);
    } catch (error: any) {
      alertMsg(t('common.error'), error?.message === 'camera-permission-denied' ? t('scans.cameraPermissionDenied') : t('attach.attachFailed'));
      return;
    }
    if (!img) return;
    setScanFilling(true);
    try {
      let guess: DocGuess = {};
      let lines: string[] = [];
      let ocrFailed = false;
      try {
        if (img.uri) { lines = await recogniseLines(img.uri); guess = parseDocText(lines); }
      } catch (e) {
        ocrFailed = true;
        console.warn('OCR failed:', e);
      }

      // What was read, field by field (label, form key, value as shown to the seafarer).
      const showDate = (iso: string) => iso.split('-').reverse().join('.');
      const found: { key: 'category' | 'name' | 'number' | 'issueDate' | 'expiryDate' | 'noExpiryDate'; label: string; value: string }[] = [];
      if (guess.category) found.push({ key: 'category', label: t('documents.form.category'), value: getCategoryTranslation(guess.category) });
      if (guess.name) found.push({ key: 'name', label: t('documents.form.documentName'), value: guess.name });
      if (guess.number) found.push({ key: 'number', label: t('documents.form.documentNumber'), value: guess.number });
      if (guess.issueDate) found.push({ key: 'issueDate', label: t('documents.form.issueDate'), value: showDate(guess.issueDate) });
      if (guess.expiryDate) found.push({ key: 'expiryDate', label: t('documents.form.expiryDate'), value: showDate(guess.expiryDate) });
      if (guess.noExpiry) found.push({ key: 'noExpiryDate', label: t('documents.form.expiryDate'), value: t('documents.form.noExpiryDate') });

      // Only empty fields are filled: what the seafarer typed is never overwritten without asking.
      const next: any = { ...formData };
      const filled: string[] = [];
      const applied: string[] = [];
      const busy: typeof found = [];
      // Expiry is one field in two shapes: a date, or the "no expiry" tick.
      const formValue = (k: string) => k === 'noExpiryDate' ? (next.noExpiryDate ? true : next.expiryDate || '') : k === 'expiryDate' ? (next.noExpiryDate ? true : next.expiryDate) : next[k];
      const guessValue = (k: string) => k === 'noExpiryDate' ? true : (guess as any)[k];
      const apply = (k: string) => {
        if (k === 'noExpiryDate') { next.noExpiryDate = true; next.expiryDate = ''; }
        else { next[k] = (guess as any)[k]; if (k === 'expiryDate') next.noExpiryDate = false; }
      };
      for (const f of found) {
        const cur = formValue(f.key);
        if (!cur) { apply(f.key); filled.push(`${f.label}: ${f.value}`); applied.push(f.key); }
        else if (cur !== guessValue(f.key)) busy.push(f);
      }

      // Already filled fields that read differently: offer to replace them.
      if (busy.length) {
        const choice = await chooseAsync(
          t('documents.scanFill.title'),
          `${filled.length ? `${t('documents.scanFill.filled')}\n• ${filled.join('\n• ')}\n\n` : ''}${t('documents.scanFill.busy')}\n• ${busy.map(f => `${f.label}: ${f.value}`).join('\n• ')}`,
          [
            { text: t('documents.scanFill.keep'), value: 'keep', style: 'ghost' },
            { text: t('documents.scanFill.replace'), value: 'replace', style: 'primary' },
          ]
        );
        if (choice === 'replace') {
          for (const f of busy) {
            apply(f.key);
            filled.push(`${f.label}: ${f.value}`);
            applied.push(f.key);
          }
        }
      }
      setFormData(next);
      if (applied.length) setScanKeys(prev => Array.from(new Set([...prev, ...applied])));

      const pdfName = docFileName(next.name, next.expiryDate, next.noExpiryDate);
      const f = await buildPdfFromImages(SCANS_DIR, [img], pdfName);
      if (f) setAttachedFiles(prev => [...prev, f]);

      // Test builds (.preview / dev) show what the phone actually read, to tune the parser.
      if (__DEV__ || (Application.applicationId || '').endsWith('.preview')) {
        const raw = lines.length ? lines.join('\n') : (ocrFailed ? 'OCR error' : '(empty)');
        const dbg = await chooseAsync('OCR text (test build)', raw.slice(0, 3000), [
          { text: 'Share', value: 'share', style: 'ghost' },
          { text: 'OK', value: 'ok', style: 'primary' },
        ]);
        if (dbg === 'share') await Share.share({ message: `SDM OCR\n${raw}\n\n${JSON.stringify(guess)}` }).catch(() => {});
      }

      if (!busy.length || filled.length) {
        alertMsg(
          t('documents.scanFill.title'),
          filled.length
            ? `${t('documents.scanFill.filled')}\n• ${filled.join('\n• ')}\n\n${t('documents.scanFill.check')}`
            : found.length
              ? t('documents.scanFill.sameAsForm')
              : ocrFailed
                ? t('documents.scanFill.ocrFailed')
                : lines.length
                  ? t('documents.scanFill.nothing')
                  : t('documents.scanFill.noText')
        );
      }
    } catch (error) {
      console.error('Scan fill failed:', error);
      alertMsg(t('common.error'), t('attach.attachFailed'));
    } finally {
      setScanFilling(false);
    }
  };

  const handleAttachFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });

      if (result.canceled) {
        return;
      }

      const file = result.assets[0];
      
      // Проверка размера файла (3MB = 3 * 1024 * 1024 bytes)
      if (file.size && file.size > 3 * 1024 * 1024) {
        alertMsg(
          t('common.error'), 
          'File size exceeds 3MB limit. Please choose a smaller file.'
        );
        return;
      }

      // Генерируем имя файла
      const destinationUri = await uniqueDest(SCANS_DIR, docFileName(formData.name, formData.expiryDate, formData.noExpiryDate));
      const fileName = destinationUri.split('/').pop() as string;

      // Копируем файл в директорию приложения
      await FileSystem.copyAsync({
        from: file.uri,
        to: destinationUri,
      });

      const newFile: AttachedFile = {
        fileName,
        uri: destinationUri,
        size: file.size || 0,
        uploadDate: new Date().toISOString(),
      };

      setAttachedFiles([...attachedFiles, newFile]);
      
      alertMsg('Success', `File "${file.name}" attached successfully`);
    } catch (error) {
      console.error('Error picking document:', error);
      alertMsg(t('common.error'), 'Failed to attach file. Please try again.');
    }
  };

  const getDaysUntilExpiry = (expiryDate: string): number => {
    if (!expiryDate) return 9999;
    const today = new Date();
    const expiry = new Date(expiryDate);
    const diff = expiry.getTime() - today.getTime();
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  };

  const getExpiryColor = (days: number): string => {
    if (days < 60) return '#f44336';
    if (days <= 90) return '#ffc107';
    return '#4caf50';
  };

  const expiresWithin = (doc: Document, months: number): boolean => {
    if (doc.noExpiryDate || !doc.expiryDate) return false;
    const limit = new Date();
    limit.setMonth(limit.getMonth() + months);
    return new Date(doc.expiryDate).getTime() <= limit.getTime();
  };
  const expiringCount = state.documents.filter(d => expiresWithin(d, expiringMonths)).length;

  const filteredDocs = state.documents.filter(doc => {
    if (expiringOn && !expiresWithin(doc, expiringMonths)) return false;
    const query = searchQuery.toLowerCase();
    const matchesSearch =
      doc.name.toLowerCase().includes(query) ||
      doc.category.toLowerCase().includes(query) ||
      doc.number.toLowerCase().includes(query);
    const matchesCategory = selectedCategory === null || doc.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  const groupedDocs = filteredDocs.reduce((acc, doc) => {
    const key = sortMode === 'type' && !expiringOn ? doc.category : 'all';
    if (!acc[key]) acc[key] = [];
    acc[key].push(doc);
    return acc;
  }, {} as Record<string, Document[]>);

  if (sortMode === 'date' || expiringOn) {
    groupedDocs.all?.sort((a, b) => {
      const daysA = getDaysUntilExpiry(a.expiryDate);
      const daysB = getDaysUntilExpiry(b.expiryDate);
      return daysA - daysB;
    });
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ImageBackground 
        source={GHOST_SPERMWHALE_BG} 
        style={[styles.container, isDark ? styles.backgroundDark : styles.backgroundLight]} 
        imageStyle={[styles.whaleImage, { opacity: isDark ? 0.15 : 0.08, tintColor: isDark ? '#64b5f6' : '#2B7CC1' }]}
      >
        <View style={styles.categoryFilterRow}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.categoryFilterContent, isTablet && styles.categoryFilterContentTablet]}
          >
            <TouchableOpacity
              style={[styles.categoryFilterChip, selectedCategory === null && !expiringOn ? styles.categoryFilterChipActive : (isDark ? styles.categoryFilterChipDark : styles.categoryFilterChipLight)]}
              onPress={() => { setSelectedCategory(null); setExpiringOn(false); }}
            >
              <Text style={[styles.categoryFilterChipText, selectedCategory === null && !expiringOn ? styles.categoryFilterChipTextActive : (isDark ? styles.textMuted : styles.textMutedLight)]}>
                {t('documents.categories.all')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.categoryFilterChip, expiringOn ? styles.expiringChipActive : (isDark ? styles.categoryFilterChipDark : styles.categoryFilterChipLight)]}
              onPress={() => { setExpiringOn(!expiringOn); setSelectedCategory(null); }}
            >
              <Text style={[styles.categoryFilterChipText, expiringOn ? styles.categoryFilterChipTextActive : { color: isDark ? '#ffb74d' : '#e65100' }]}>
                {t('documents.expiringSoon')}{expiringCount ? ` · ${expiringCount}` : ''}
              </Text>
            </TouchableOpacity>
            {CATEGORIES.map(cat => (
              <TouchableOpacity
                key={cat}
                style={[styles.categoryFilterChip, selectedCategory === cat ? styles.categoryFilterChipActive : (isDark ? styles.categoryFilterChipDark : styles.categoryFilterChipLight)]}
                onPress={() => { setExpiringOn(false); setSelectedCategory(selectedCategory === cat ? null : cat); }}
              >
                <Text style={[styles.categoryFilterChipText, selectedCategory === cat ? styles.categoryFilterChipTextActive : (isDark ? styles.textMuted : styles.textMutedLight)]}>
                  {getCategoryTranslation(cat)}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        <View style={isTablet ? styles.searchRowTablet : styles.searchRow}>
          <View style={[styles.searchInputContainer, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.5)', borderColor: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.1)' }]}>
            <Ionicons name="search" size={20} color={isDark ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.4)'} style={styles.searchIcon} />
            <TextInput 
              style={[styles.searchInput, { color: isDark ? '#fff' : '#333' }]} 
              placeholder={t('documents.searchPlaceholder')} 
              placeholderTextColor={isDark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)'} 
              value={searchQuery} 
              onChangeText={setSearchQuery} 
            />
          </View>
          <TouchableOpacity 
            style={[styles.sortToggleButton, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.5)', borderColor: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.1)' }]} 
            onPress={handleSortModeChange}
          >
            <Ionicons name={sortMode === 'type' ? 'list' : 'time'} size={22} color={isDark ? '#64b5f6' : '#1976d2'} />
          </TouchableOpacity>
          <TouchableOpacity 
            style={[styles.addButton, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.5)', borderColor: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.1)' }]} 
            onPress={handleAdd}
          >
            <Ionicons name="add" size={28} color={isDark ? '#64b5f6' : '#1976d2'} />
          </TouchableOpacity>
        </View>

        {expiringOn && (
          <View style={[styles.expiringRow, isTablet && styles.expiringRowTablet]}>
            <Text style={[styles.expiringLabel, isDark ? styles.textMuted : styles.textMutedLight]}>{t('documents.expiringWithin')}</Text>
            {[3, 6, 9, 12].map(m => (
              <TouchableOpacity
                key={m}
                style={[styles.expiringMonthChip, expiringMonths === m ? styles.expiringChipActive : (isDark ? styles.categoryFilterChipDark : styles.categoryFilterChipLight)]}
                onPress={() => setExpiringMonths(m)}
              >
                <Text style={[styles.categoryFilterChipText, expiringMonths === m ? styles.categoryFilterChipTextActive : (isDark ? styles.textMuted : styles.textMutedLight)]}>
                  {t('documents.monthsShort', { count: m })}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

      <ScrollView style={styles.list} showsVerticalScrollIndicator={false} contentContainerStyle={isTablet ? styles.listContentTablet : undefined}>
        {Object.keys(groupedDocs).length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="document-outline" size={64} color={isDark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)'} />
            <Text style={[styles.emptyText, isDark ? styles.textMuted : styles.textMutedLight]}>{t('documents.addDocument')}</Text>
          </View>
        ) : (
          Object.entries(groupedDocs).map(([category, docs]) => (
            <View key={category} style={styles.categoryGroup}>
              {sortMode === 'type' && <Text style={[styles.categoryHeader, isDark ? styles.textLight : styles.textDark]}>{getCategoryTranslation(category)}</Text>}
              <View style={isTablet ? styles.docsGridTablet : undefined}>
              {docs.map((doc) => {
                const days = getDaysUntilExpiry(doc.expiryDate);
                const hasAttachments = documentAttachments[doc.id] && documentAttachments[doc.id].length > 0;
                return (
                  <TouchableOpacity key={doc.id} style={[styles.card, isDark ? styles.cardDark : styles.cardLight, isTablet && styles.cardTablet]} onPress={() => handleView(doc)} activeOpacity={0.7}>
                    <View style={styles.cardRow}>
                      <View style={styles.cardTitleContainer}>
                        <Text style={[styles.cardTitle, isDark ? styles.textLight : styles.textDark]}>{doc.name}</Text>
                      </View>
                      <View style={styles.cardActions}>
                        <TouchableOpacity onPress={(e) => { e.stopPropagation(); handleEdit(doc); }} style={styles.iconButton}>
                          <Ionicons name="pencil" size={20} color="#1976d2" />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={(e) => { e.stopPropagation(); handleDelete(doc.id); }} style={styles.iconButton}>
                          <Ionicons name="trash-outline" size={20} color="#f44336" />
                        </TouchableOpacity>
                      </View>
                    </View>
                    <View style={styles.cardSubRow}>
                      {hasAttachments && (
                        <Ionicons name="attach" size={16} color="#00ffff" style={{ marginRight: 4 }} />
                      )}
                      {!doc.noExpiryDate && doc.expiryDate && (
                        <View style={[styles.expiryBadgeCompact, { backgroundColor: getExpiryColor(days) }]}>
                          <Text style={styles.expiryTextCompact}>{days}d</Text>
                        </View>
                      )}
                      {doc.number && <Text style={[styles.cardSubText, isDark ? styles.textMuted : styles.textMutedLight]}>№ {doc.number}</Text>}
                    </View>
                  </TouchableOpacity>
                );
              })}
              </View>
            </View>
          ))
        )}
        <View style={{ height: 40 }} />
      </ScrollView>

      <Modal visible={showModal} transparent animationType="fade" onRequestClose={() => setShowModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <View style={[styles.modalOverlay, { paddingTop: insets.top + 10 }]}>
            <View style={[styles.modalContent, isDark ? styles.modalDark : styles.modalLight, isTablet && styles.modalContentTablet]}>
              <View style={[styles.modalHeader, { borderBottomColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)' }]}>
                <Text style={[styles.modalTitle, isDark ? styles.textLight : styles.textDark]}>
                  {isViewMode ? t('documents.viewDocument') : (editingDoc ? t('documents.editDocument') : t('documents.addDocument'))}
                </Text>
                <TouchableOpacity onPress={() => setShowModal(false)} style={styles.closeBtn}>
                  <Ionicons name="close" size={24} color={isDark ? '#fff' : '#333'} />
                </TouchableOpacity>
              </View>
              <ScrollView 
                style={styles.modalForm} 
                showsVerticalScrollIndicator={false} 
                keyboardShouldPersistTaps="handled"
                bounces={false}
                contentContainerStyle={{ paddingBottom: 100 }}
              >
                {/* Форма добавления/редактирования */}
                {!isViewMode && Platform.OS !== 'web' && ocrSupported() && (
                  <TouchableOpacity style={[styles.scanFillButton, glassEdge('blue', isDark)]} onPress={handleScanFill} disabled={scanFilling} activeOpacity={0.8}>
                    <GlassFill tone="blue" isDark={isDark} />
                    <Ionicons name={scanFilling ? 'hourglass-outline' : 'scan-outline'} size={20} color="#fff" />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.scanFillText}>{scanFilling ? t('documents.scanFill.working') : t('documents.scanFill.button')}</Text>
                      <Text style={styles.scanFillHint}>{t('documents.scanFill.hint')}</Text>
                    </View>
                  </TouchableOpacity>
                )}
                <Text style={[styles.label, isDark ? styles.textMuted : styles.textMutedLight]}>{t('documents.form.category')}</Text>
                <ScrollView 
                  horizontal 
                  showsHorizontalScrollIndicator={false} 
                  style={styles.categoryPicker}
                  nestedScrollEnabled={true}
                  directionalLockEnabled={true}
                  scrollEnabled={!isViewMode}
                >
                  {CATEGORIES.map(cat => (
                    <TouchableOpacity 
                      key={`chip-${cat}`} 
                      style={[styles.categoryChip, formData.category === cat ? styles.categoryChipActive : (isDark ? styles.categoryChipInactiveDark : styles.categoryChipInactiveLight)]} 
                      onPress={() => !isViewMode && setFormData({ ...formData, category: cat })}
                      disabled={isViewMode}
                    >
                      <Text style={[styles.categoryChipText, formData.category === cat ? styles.categoryChipTextActive : (isDark ? styles.textMuted : styles.textMutedLight)]}>{getCategoryTranslation(cat)}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                
                <Text style={[styles.label, isDark ? styles.textMuted : styles.textMutedLight]}>{t('documents.form.documentName')}</Text>
                <TextInput 
                  style={[styles.input, isDark ? styles.inputDark : styles.inputLight]} 
                  value={formData.name} 
                  onChangeText={(text) => setFormData({ ...formData, name: text })} 
                  placeholder={t('documents.form.namePlaceholder')} 
                  placeholderTextColor={isDark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)'} 
                  editable={!isViewMode}
                />
                
                <Text style={[styles.label, isDark ? styles.textMuted : styles.textMutedLight]}>{t('documents.form.documentNumber')}</Text>
                <TextInput 
                  style={[styles.input, isDark ? styles.inputDark : styles.inputLight]} 
                  value={formData.number} 
                  onChangeText={(text) => setFormData({ ...formData, number: text })} 
                  placeholder={t('documents.form.numberPlaceholder')} 
                  placeholderTextColor={isDark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)'} 
                  editable={!isViewMode}
                />
                
                <SimpleDatePicker
                  label={t('documents.form.issueDate')} 
                  value={formData.issueDate} 
                  onChange={(date) => {
                    if (!isViewMode) {
                      const issueDate = new Date(date);
                      const expiryDate = new Date(issueDate);
                      expiryDate.setFullYear(expiryDate.getFullYear() + 5);
                      const expiryDateString = expiryDate.toISOString().split('T')[0];
                      setFormData({ ...formData, issueDate: date, expiryDate: formData.noExpiryDate ? '' : expiryDateString });
                    }
                  }} 
                  isDark={isDark}
                  disabled={isViewMode}
                />

                <View style={styles.checkboxContainer}>
                  <TouchableOpacity 
                    style={styles.checkboxRow} 
                    onPress={() => !isViewMode && setFormData({ ...formData, noExpiryDate: !formData.noExpiryDate })} 
                    activeOpacity={0.7}
                    disabled={isViewMode}
                  >
                    <View style={[styles.checkbox, isDark ? styles.checkboxDark : styles.checkboxLight]}>{formData.noExpiryDate && <Ionicons name="checkmark" size={16} color="#1976d2" />}</View>
                    <Text style={[styles.checkboxLabel, isDark ? styles.textLight : styles.textDark]}>{t('documents.form.noExpiryDate')}</Text>
                  </TouchableOpacity>
                </View>

                {!formData.noExpiryDate && (
                  <SimpleDatePicker 
                    label={t('documents.form.expiryDate')} 
                    value={formData.expiryDate} 
                    onChange={(date) => !isViewMode && setFormData({ ...formData, expiryDate: date })} 
                    isDark={isDark}
                    disabled={isViewMode}
                  />
                )}

                <Text style={[styles.label, isDark ? styles.textMuted : styles.textMutedLight]}>{t('documents.form.issuePlace')}</Text>
                <TextInput 
                  style={[styles.input, isDark ? styles.inputDark : styles.inputLight]} 
                  value={formData.issuePlace} 
                  onChangeText={(text) => setFormData({ ...formData, issuePlace: text })} 
                  placeholder={t('documents.form.issuePlaceholder')} 
                  placeholderTextColor={isDark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)'} 
                  editable={!isViewMode}
                />
                
                <Text style={[styles.label, isDark ? styles.textMuted : styles.textMutedLight]}>{t('navigation.notes')}</Text>
                <TextInput 
                  style={[styles.input, styles.textArea, isDark ? styles.inputDark : styles.inputLight]} 
                  value={formData.notes} 
                  onChangeText={(text) => setFormData({ ...formData, notes: text })} 
                  placeholder={t('documents.form.additionalNotesPlaceholder')} 
                  placeholderTextColor={isDark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)'} 
                  multiline 
                  numberOfLines={4} 
                  editable={!isViewMode}
                />
                
                {/* Отображение прикрепленных файлов */}
                {attachedFiles.length > 0 && (
                  <View style={styles.attachedFilesContainer}>
                    <Text style={[styles.label, isDark ? styles.textMuted : styles.textMutedLight]}>
                      Attached Files ({attachedFiles.length})
                    </Text>
                    {attachedFiles.map((file, index) => (
                      <View key={index} style={[styles.fileItem, isDark ? styles.fileItemDark : styles.fileItemLight]}>
                        <Ionicons name="document-attach" size={20} color="#00ffff" />
                        <Text style={[styles.fileName, isDark ? styles.textLight : styles.textDark]} numberOfLines={1}>
                          {file.fileName}
                        </Text>
                        <Text style={[styles.fileSize, isDark ? styles.textMuted : styles.textMutedLight]}>
                          {(file.size / 1024).toFixed(1)} KB
                        </Text>
                      </View>
                    ))}
                  </View>
                )}

                <View style={styles.modalButtons}>
                  {!isViewMode && <GlowButton onPress={openAttachMenu} isDark={isDark} />}
                  
                  <TouchableOpacity 
                    style={[styles.button, styles.buttonSecondary, glassEdge('clear', isDark)]} 
                    onPress={() => setShowModal(false)}
                  >
                    <GlassFill tone="clear" isDark={isDark} />
                    <Text style={[styles.buttonSecondaryText, { color: isDark ? '#90CAF9' : '#1565C0' }]}>{t('common.cancel')}</Text>
                  </TouchableOpacity>
                  
                  {isViewMode ? (
                    <TouchableOpacity 
                      style={[styles.button, styles.buttonPrimary, glassEdge('blue', isDark)]} 
                      onPress={() => setIsViewMode(false)}
                    >
                      <GlassFill tone="blue" isDark={isDark} />
                      <Text style={styles.buttonPrimaryText}>{t('common.edit')}</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity 
                      style={[styles.button, styles.buttonPrimary, glassEdge('blue', isDark)]} 
                      onPress={handleSave}
                    >
                      <GlassFill tone="blue" isDark={isDark} />
                      <Text style={styles.buttonPrimaryText}>{t('common.save')}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
        <ScanPickerModal
          visible={!!scanPickerItems}
          scans={scanPickerItems || []}
          isDark={isDark}
          onSelect={onScanSelected}
          onClose={() => setScanPickerItems(null)}
        />
        {cropElement}
        {/* Dialogs raised from inside this modal must render here, not at the root */}
        <DialogHost />
      </Modal>
      </ImageBackground>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  whaleImage: { 
    resizeMode: 'contain', 
    width: '100%', 
    height: '100%', 
    position: 'absolute', 
    right: -10, 
    bottom: -100 
  },
  backgroundDark: { backgroundColor: 'transparent' },
  backgroundLight: { backgroundColor: 'transparent' },
  categoryFilterRow: { height: 40, marginTop: 8, marginBottom: 2, overflow: 'hidden' },
  categoryFilterContent: { paddingHorizontal: 16, gap: 8, flexDirection: 'row', alignItems: 'center', height: 40 },
  categoryFilterContentTablet: { paddingHorizontal: 24 },
  categoryFilterChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, borderWidth: 1 },
  expiringChipActive: { backgroundColor: '#ef6c00', borderColor: '#ef6c00' },
  expiringRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginHorizontal: 16, marginBottom: 8 },
  expiringRowTablet: { alignSelf: 'center', width: '100%', maxWidth: 800, paddingHorizontal: 24, marginHorizontal: 0 },
  expiringLabel: { fontSize: 13, marginRight: 2 },
  expiringMonthChip: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 16, borderWidth: 1 },
  categoryFilterChipActive: { backgroundColor: '#1976d2', borderColor: '#1976d2' },
  categoryFilterChipDark: { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.15)' },
  categoryFilterChipLight: { backgroundColor: 'rgba(255,255,255,0.5)', borderColor: 'rgba(0,0,0,0.1)' },
  categoryFilterChipText: { fontSize: 13 },
  categoryFilterChipTextActive: { color: '#fff', fontWeight: '600' },
  searchRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginTop: 8, marginBottom: 8, gap: 8 },
  // ↓ НОВЫЕ СТИЛИ iPad
  searchRowTablet: { flexDirection: 'row', alignItems: 'center', marginTop: 8, marginBottom: 8, gap: 8, alignSelf: 'center', width: '100%', maxWidth: 800, paddingHorizontal: 24 },
  listContentTablet: { alignItems: 'center' },
  docsGridTablet: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cardTablet: { flex: 1, minWidth: 280, maxWidth: '48%', marginBottom: 0 },
  modalContentTablet: { maxWidth: 680 },
  // ↑ КОНЕЦ НОВЫХ СТИЛЕЙ
  searchInputContainer: { flex: 1, flexDirection: 'row', alignItems: 'center', borderRadius: 12, padding: 8, borderWidth: 1, height: 46 },
  addButton: { width: 46, height: 46, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  sortToggleButton: { width: 46, height: 46, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  searchIcon: { marginHorizontal: 8 },
  searchInput: { flex: 1, paddingVertical: 6, fontSize: 16 },
  categoryGroup: { marginBottom: 20 },
  categoryHeader: { fontSize: 16, fontWeight: '700', marginBottom: 8, paddingHorizontal: 4 },
  list: { flex: 1, paddingHorizontal: 16, paddingTop: 4 },
  card: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8 },
  cardDark: { backgroundColor: 'rgba(255, 255, 255, 0.08)' },
  cardLight: { backgroundColor: 'rgba(255, 255, 255, 0.3)' },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardSubRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  cardSubText: { fontSize: 12 },
  cardTitleContainer: { flex: 1 },
  cardTitle: { fontSize: 15, fontWeight: '600', flex: 1 },
  cardActions: { flexDirection: 'row', gap: 8 },
  iconButton: { padding: 2 },
  expiryBadgeCompact: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, minWidth: 36, alignItems: 'center' },
  expiryTextCompact: { fontSize: 11, fontWeight: '700', color: '#fff' },
  emptyState: { alignItems: 'center', marginTop: 80 },
  emptyText: { fontSize: 16, marginTop: 16 },
  modalOverlay: { 
    flex: 1, 
    backgroundColor: 'rgba(0,0,0,0.6)', 
    justifyContent: 'flex-start', 
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  modalContent: { 
    borderRadius: 20, 
    width: '100%',
    maxHeight: '90%',
    overflow: 'hidden',
    elevation: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  modalDark: { backgroundColor: '#1a2a4a' },
  modalLight: { backgroundColor: '#fff' },
  modalHeader: { 
    flexDirection: 'row', 
    justifyContent: 'space-between', 
    alignItems: 'center', 
    padding: 20, 
    borderBottomWidth: 1,
  },
  modalTitle: { fontSize: 20, fontWeight: '600' },
  modalForm: { paddingHorizontal: 20, paddingTop: 10 },
  closeBtn: { padding: 4 },
  label: { fontSize: 13, marginBottom: 8, marginTop: 12 },
  scanFillButton: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#1976d2', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, marginTop: 4, marginBottom: 4 },
  scanFillText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  scanFillHint: { color: 'rgba(255,255,255,0.8)', fontSize: 12, marginTop: 2 },
  input: { borderRadius: 12, padding: 14, fontSize: 16, borderWidth: 1 },
  inputDark: { backgroundColor: 'rgba(255,255,255,0.05)', borderColor: 'rgba(255,255,255,0.1)', color: '#fff' },
  inputLight: { backgroundColor: '#f9f9f9', borderColor: 'rgba(0,0,0,0.1)', color: '#333' },
  textArea: { height: 100, textAlignVertical: 'top' },
  categoryPicker: { marginBottom: 8 },
  categoryChip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, marginRight: 8, borderWidth: 1 },
  categoryChipActive: { backgroundColor: '#1976d2', borderColor: '#1976d2' },
  categoryChipInactiveDark: { backgroundColor: 'transparent', borderColor: 'rgba(255,255,255,0.2)' },
  categoryChipInactiveLight: { backgroundColor: 'transparent', borderColor: 'rgba(0,0,0,0.1)' },
  categoryChipText: { fontSize: 13 },
  categoryChipTextActive: { color: '#fff', fontWeight: '600' },
  modalButtons: { 
    flexDirection: 'row', 
    gap: 8, 
    marginTop: 32,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  button: { 
    flex: 1,
    padding: 5, 
    borderRadius: 12, 
    alignItems: 'center',
    justifyContent: 'center',
    height: 52,
    minWidth: 80,
  },
  buttonPrimary: { backgroundColor: '#1976d2' },
  buttonSecondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#1976d2' },
  buttonPrimaryText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  buttonSecondaryText: { color: '#1976d2', fontSize: 16, fontWeight: '600' },
  checkboxContainer: { marginVertical: 12 },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: '#1976d2', marginRight: 12, justifyContent: 'center', alignItems: 'center' },
  checkboxDark: { backgroundColor: 'transparent' },
  checkboxLight: { backgroundColor: 'transparent' },
  checkboxLabel: { fontSize: 15, fontWeight: '500' },
  textLight: { color: '#fff' },
  textDark: { color: '#333' },
  textMuted: { color: 'rgba(255, 255, 255, 0.6)' },
  textMutedLight: { color: 'rgba(0, 0, 0, 0.5)' },
  
  // Стили для кнопки скрепки с glow-эффектом
  glowButtonContainer: {
    shadowColor: '#00ffff',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 10,
    elevation: 10,
  },
  glowButton: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 255, 255, 0.15)',
    borderWidth: 2,
    borderColor: '#00ffff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  
  // Стили для отображения прикрепленных файлов
  attachedFilesContainer: {
    marginTop: 16,
    marginBottom: 8,
  },
  fileItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
    gap: 8,
  },
  fileItemDark: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  fileItemLight: {
    backgroundColor: 'rgba(0, 0, 0, 0.03)',
  },
  fileName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
  },
  fileSize: {
    fontSize: 12,
  },
});