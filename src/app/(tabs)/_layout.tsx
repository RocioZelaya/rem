import { Tabs } from 'expo-router';
import { TabBar } from '@/components/TabBar';
import { SwipeSections } from '@/features/nav/swipe';

/**
 * Todas las secciones existen como rutas; la barra muestra solo las que la usuaria eligió (ver features/nav).
 * Las tabs que no se ven siguen montadas con sus datos (vuelven al instante) y no se releen solas: cada consulta
 * se relee solo si se escribe en una tabla que lee (GEN-06). No se congelan (freezeOnBlur): medido en v3.19,
 * descongelar una tab al volver costaba más (p90 de cuadro ~93 ms contra ~53 ms) y ya no se redibujan de fondo.
 * Cada pantalla va envuelta en el gesto de deslizar a los costados (NAV-07, features/nav/swipe).
 */
/** Fuera del componente: una función nueva en cada render invalidaría la caché de pantallas del navegador */
const swipeLayout = ({ route, navigation, children }: { route: { name: string }; navigation: unknown; children: React.ReactElement }) => (
  <SwipeSections route={route} navigation={navigation as never}>
    {children}
  </SwipeSections>
);

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(p) => <TabBar {...p} />}
      screenLayout={swipeLayout}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: 'transparent' } }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="fases" />
      <Tabs.Screen name="brainrot" />
      <Tabs.Screen name="notas" />
      <Tabs.Screen name="girl-math" />
      <Tabs.Screen name="kindle" />
    </Tabs>
  );
}
