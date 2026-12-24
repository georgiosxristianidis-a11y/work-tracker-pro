import { useEffect, useMemo, useState } from 'react';

type LazyLang = 'RUS' | 'GR';
type Dict = Record<string, string>;

const dictCache: Partial<Record<LazyLang, Dict>> = {};
const inflight: Partial<Record<LazyLang, Promise<Dict>>> = {};

export function loadTranslationDict(language: string): Promise<Dict | null> {
  if (language !== 'RUS' && language !== 'GR') return Promise.resolve(null);
  const cached = dictCache[language];
  if (cached) return Promise.resolve(cached);
  const pending = inflight[language];
  if (pending) return pending;

  const promise = (language === 'RUS'
    ? import('../i18n/rus').then((m) => m.dictRUS)
    : import('../i18n/gr').then((m) => m.dictGR)
  )
    .then((dict) => {
      dictCache[language] = dict;
      delete inflight[language];
      return dict;
    })
    .catch((err) => {
      delete inflight[language];
      throw err;
    });

  inflight[language] = promise;
  return promise;
}

export function useTranslation(language: string) {
  const lazyLang: LazyLang | null = language === 'RUS' || language === 'GR' ? language : null;
  const [, setLoadedVersion] = useState(0);
  const activeDict = lazyLang ? dictCache[lazyLang] : undefined;

  useEffect(() => {
    if (!lazyLang || activeDict) return;
    if (dictCache[lazyLang]) {
      setLoadedVersion((v) => v + 1);
      return;
    }
    let active = true;
    void loadTranslationDict(lazyLang)
      .then(() => {
        if (active) setLoadedVersion((v) => v + 1);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [lazyLang, activeDict]);

  return useMemo(() => {
    if (!activeDict) {
      return (key: string) => key;
    }
    return (key: string) => activeDict[key] || key;
  }, [activeDict]);
}
