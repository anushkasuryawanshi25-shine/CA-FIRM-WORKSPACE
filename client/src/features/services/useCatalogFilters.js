import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';

export const SEARCH_DEBOUNCE_MS = 350;

/**
 * Cancels superseded in-flight queries when filter/search parameters change
 * so stale responses cannot consume bandwidth or race newer searches.
 */
export function useCancelStaleQuery(queryKey, enabled = true) {
  const queryClient = useQueryClient();
  const prevKeyRef = useRef(null);
  const serializedKey = JSON.stringify(queryKey);

  useEffect(() => {
    const prevEntry = prevKeyRef.current;
    if (prevEntry && prevEntry.serialized !== serializedKey) {
      queryClient.cancelQueries({ queryKey: prevEntry.key, exact: true }, { silent: true });
    }
    prevKeyRef.current = enabled ? { serialized: serializedKey, key: queryKey } : null;
    // Track serializedKey so inline filter objects inside queryKey do not cancel identical keys.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serializedKey, enabled, queryClient]);
}

export function createInitialCatalogFilters(defaultFilters, defaultSort) {
  return {
    page: 1,
    searchInput: '',
    appliedSearch: '',
    filters: { ...defaultFilters },
    sort: defaultSort,
    defaultFilters: { ...defaultFilters },
    defaultSort,
  };
}

export function catalogFilterReducer(state, action) {
  switch (action.type) {
    case 'INPUT_CHANGED':
      return {
        ...state,
        searchInput: action.value,
      };

    case 'DEBOUNCE_COMMIT': {
      const nextSearch = state.searchInput.trim();
      if (nextSearch === state.appliedSearch) {
        return state;
      }
      return {
        ...state,
        appliedSearch: nextSearch,
        page: 1,
      };
    }

    case 'SUBMIT_SEARCH': {
      const nextSearch = state.searchInput.trim();
      return {
        ...state,
        appliedSearch: nextSearch,
        page: 1,
      };
    }

    case 'CLEAR_SEARCH':
      return {
        ...state,
        searchInput: '',
        appliedSearch: '',
        page: 1,
      };

    case 'FILTER_CHANGED':
      return {
        ...state,
        appliedSearch: state.searchInput.trim(),
        filters: {
          ...state.filters,
          [action.key]: action.value,
        },
        page: 1,
      };

    case 'SORT_CHANGED':
      return {
        ...state,
        appliedSearch: state.searchInput.trim(),
        sort: action.value,
        page: 1,
      };

    case 'PAGE_CHANGED':
      return {
        ...state,
        page: Math.max(1, action.page),
      };

    case 'RESET_FILTERS':
      return createInitialCatalogFilters(state.defaultFilters, state.defaultSort);

    default:
      return state;
  }
}

export function hasActiveCatalogFilters(state) {
  if (state.searchInput.trim() !== '' || state.appliedSearch !== '') {
    return true;
  }
  if (state.sort !== state.defaultSort) {
    return true;
  }
  return Object.keys(state.defaultFilters).some((key) => state.filters[key] !== state.defaultFilters[key]);
}

export function useCatalogFilters({ defaultFilters, defaultSort, debounceMs = SEARCH_DEBOUNCE_MS }) {
  const [state, dispatch] = useReducer(
    catalogFilterReducer,
    { defaultFilters, defaultSort },
    ({ defaultFilters: df, defaultSort: ds }) => createInitialCatalogFilters(df, ds)
  );

  const debounceTimerRef = useRef(null);

  const clearPendingDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearPendingDebounce, [clearPendingDebounce]);

  const setSearchInput = useCallback(
    (value) => {
      dispatch({ type: 'INPUT_CHANGED', value });
      clearPendingDebounce();
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        dispatch({ type: 'DEBOUNCE_COMMIT' });
      }, debounceMs);
    },
    [clearPendingDebounce, debounceMs]
  );

  const submitSearch = useCallback(() => {
    clearPendingDebounce();
    dispatch({ type: 'SUBMIT_SEARCH' });
  }, [clearPendingDebounce]);

  const clearSearch = useCallback(() => {
    clearPendingDebounce();
    dispatch({ type: 'CLEAR_SEARCH' });
  }, [clearPendingDebounce]);

  const setFilter = useCallback(
    (key, value) => {
      clearPendingDebounce();
      dispatch({ type: 'FILTER_CHANGED', key, value });
    },
    [clearPendingDebounce]
  );

  const setSort = useCallback(
    (value) => {
      clearPendingDebounce();
      dispatch({ type: 'SORT_CHANGED', value });
    },
    [clearPendingDebounce]
  );

  const setPage = useCallback((nextPageOrUpdater) => {
    dispatch({
      type: 'PAGE_CHANGED',
      page: typeof nextPageOrUpdater === 'function' ? nextPageOrUpdater(state.page) : nextPageOrUpdater,
    });
  }, [state.page]);

  const resetFilters = useCallback(() => {
    clearPendingDebounce();
    dispatch({ type: 'RESET_FILTERS' });
  }, [clearPendingDebounce]);

  const isFiltered = useMemo(() => hasActiveCatalogFilters(state), [state]);

  return {
    state,
    isFiltered,
    setSearchInput,
    submitSearch,
    clearSearch,
    setFilter,
    setSort,
    setPage,
    resetFilters,
  };
}
