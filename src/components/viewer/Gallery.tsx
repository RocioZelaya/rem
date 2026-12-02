import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { FlatList, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Dots } from './Dots';
import { pageAt } from './geometry';

/** Dónde va la imagen dentro de la página: lo que queda libre arriba, abajo y a los costados */
export interface Frame {
  top: number;
  bottom: number;
  side: number;
}

export interface SlideCtx {
  /** es la imagen que se está mirando */
  current: boolean;
  /** la caja donde va la foto o el video */
  box: { width: number; height: number };
  onZoomChange: (zoomed: boolean) => void;
}

interface Props<T> {
  items: T[];
  keyOf: (item: T, i: number) => string;
  /** la página entera (las imágenes se deslizan desde cualquier parte) */
  width: number;
  height: number;
  frame: Frame;
  /** a cuánto del borde de abajo van los puntitos */
  dotsBottom: number;
  initial?: number;
  renderSlide: (item: T, i: number, ctx: SlideCtx) => ReactNode;
  onIndexChange?: (i: number) => void;
  onZoomChange?: (zoomed: boolean) => void;
  slideLabel?: (i: number) => string;
}

/**
 * Las imágenes de un post o tweet, de costado, con puntitos tocables (DIS-14).
 * Para que deslizar sea fluido (IG-20): cada página tiene tamaño fijo, el índice se sigue mientras deslizás
 * (sin esperar al final), frena rápido y de a una página.
 */
export function Gallery<T>({ items, keyOf, width, height, frame, dotsBottom, initial = 0, renderSlide, onIndexChange, onZoomChange, slideLabel }: Props<T>) {
  const first = Math.min(Math.max(0, initial), Math.max(0, items.length - 1));
  const [at, setAt] = useState(first);
  const [zoomed, setZoomed] = useState(false);
  const list = useRef<FlatList<T>>(null);
  const box = { width: width - frame.side * 2, height: height - frame.top - frame.bottom };

  useEffect(() => {
    onIndexChange?.(at);
  }, [at, onIndexChange]);

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const i = pageAt(e.nativeEvent.contentOffset.x, width, items.length);
      setAt((prev) => (prev === i ? prev : i));
    },
    [width, items.length],
  );

  const zoom = useCallback(
    (z: boolean) => {
      setZoomed(z);
      onZoomChange?.(z);
    },
    [onZoomChange],
  );

  const pick = (i: number) => {
    setAt(i);
    list.current?.scrollToIndex({ index: i, animated: Math.abs(i - at) <= 3 });
  };

  return (
    <View style={{ width, height }}>
      <FlatList
        ref={list}
        data={items}
        keyExtractor={keyOf}
        horizontal
        pagingEnabled
        decelerationRate="fast"
        disableIntervalMomentum
        scrollEnabled={!zoomed && items.length > 1}
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        bounces={false}
        // con el recorte de Android las páginas que vuelven a la pantalla a veces no se redibujaban (fotos de X en blanco)
        removeClippedSubviews={false}
        initialScrollIndex={first}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        windowSize={3}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onScroll={onScroll}
        scrollEventThrottle={32}
        renderItem={({ item, index }) => (
          <View
            style={{ width, height, paddingTop: frame.top, paddingHorizontal: frame.side }}
            accessible={!!slideLabel}
            accessibilityLabel={slideLabel?.(index)}
          >
            {renderSlide(item, index, { current: index === at, box, onZoomChange: zoom })}
          </View>
        )}
      />
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: dotsBottom }}>
        <Dots count={items.length} at={at} onPick={pick} disabled={zoomed} />
      </View>
    </View>
  );
}
