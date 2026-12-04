import React from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { PROGRAMMING_LANGUAGES, type ProgrammingLanguage } from '@nec-elite/constants';

const QUICK_SYMBOLS = ['{', '}', '(', ')', '[', ']', ';', ':', '=', '    '];

export function MobileCodeEditor({
  language,
  onChangeLanguage,
  value,
  onChangeValue,
}: {
  language: ProgrammingLanguage;
  onChangeLanguage: (lang: ProgrammingLanguage) => void;
  value: string;
  onChangeValue: (code: string) => void;
}) {
  return (
    <View style={styles.container}>
      <View style={styles.langRow}>
        {Object.values(PROGRAMMING_LANGUAGES).map((lang) => {
          const active = lang === language;
          return (
            <TouchableOpacity
              key={lang}
              style={[styles.langPill, active && styles.langPillActive]}
              onPress={() => onChangeLanguage(lang)}
            >
              <Text style={[styles.langText, active && styles.langTextActive]}>{lang}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.symbolBar}>
        {QUICK_SYMBOLS.map((sym, idx) => (
          <TouchableOpacity
            key={idx}
            style={styles.symBtn}
            onPress={() => onChangeValue(`${value}${sym}`)}
          >
            <Text style={styles.symText}>{sym === '    ' ? 'TAB' : sym}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <TextInput
        style={styles.editorInput}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        textAlignVertical="top"
        value={value}
        onChangeText={onChangeValue}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8 },
  langRow: { flexDirection: 'row', gap: 8 },
  langPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
  },
  langPillActive: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8' },
  langText: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  langTextActive: { color: '#ffffff' },
  symbolBar: { flexGrow: 0 },
  symBtn: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 6,
    marginRight: 6,
  },
  symText: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontWeight: '700',
    fontSize: 13,
    color: '#0f172a',
  },
  editorInput: {
    minHeight: 240,
    backgroundColor: '#0f172a',
    color: '#e2e8f0',
    borderRadius: 10,
    padding: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 13,
  },
});
