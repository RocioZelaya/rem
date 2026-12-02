import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { openNavSettings } from "@/features/nav/NavSettingsSheet";
import { tabDef, useTabPrefs } from "@/features/nav/tabs";
import { t } from "@/i18n";
import { colors, fonts, motion } from "@/theme/tokens";
import { Icon, IconName } from "./Icon";
import { Press } from "./Press";

function Tab({
  focused,
  label,
  icon,
  compact,
  crowded,
  onPress,
}: {
  focused: boolean;
  label: string;
  icon: IconName;
  compact: boolean;
  /** muchas secciones: solo el ícono */
  crowded: boolean;
  onPress: () => void;
}) {
  const v = useSharedValue(focused ? 1 : 0);
  useEffect(() => {
    v.value = withSpring(focused ? 1 : 0, motion.springSoft);
  }, [focused, v]);
  const blob = useAnimatedStyle(() => ({
    opacity: v.value,
    transform: [{ scale: 0.6 + v.value * 0.4 }],
  }));
  const lift = useAnimatedStyle(() => ({
    transform: [{ translateY: -v.value * 2 }],
  }));
  return (
    <Pressable
      onPress={onPress}
      style={{ flex: 1, alignItems: "center", paddingVertical: 8 }}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: focused }}
    >
      <Animated.View
        style={[
          {
            position: "absolute",
            top: 6,
            width: crowded ? 36 : compact ? 44 : 52,
            height: 30,
            borderRadius: 15,
            backgroundColor: colors.blush,
          },
          blob,
        ]}
      />
      <Animated.View style={lift}>
        <Icon
          name={icon}
          color={focused ? colors.ink : colors.inkSoft}
          size={compact ? 22 : 24}
        />
      </Animated.View>
      {!crowded && (
        <Text
          numberOfLines={1}
          style={{
            fontFamily: focused ? fonts.title : fonts.titleSemi,
            fontSize: compact ? 10 : 12,
            color: focused ? colors.ink : colors.inkSoft,
            marginTop: 3,
          }}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function TabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const prefs = useTabPrefs();
  const routes = prefs.visible
    .map((name) => state.routes.find((r) => r.name === name))
    .filter((r) => !!r);
  const compact = routes.length > 4;
  // con más de 6 no entran los nombres: solo íconos
  const crowded = routes.length > 6;

  return (
    <View
      style={{
        position: "absolute",
        left: 14,
        right: 14,
        bottom: insets.bottom + 10,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
      }}
    >
      <View
        style={[
          bubble,
          {
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            borderRadius: 26,
            paddingHorizontal: 6,
          },
        ]}
      >
        {routes.map((route) => {
          const focused = state.routes[state.index]?.key === route.key;
          const def = tabDef(route.name);
          return (
            <Tab
              key={route.key}
              focused={focused}
              compact={compact}
              crowded={crowded}
              label={def?.title ?? route.name}
              icon={def?.icon ?? "note"}
              onPress={() => {
                const e = navigation.emit({
                  type: "tabPress",
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!focused && !e.defaultPrevented)
                  navigation.navigate(route.name);
              }}
            />
          );
        })}
      </View>
      <Press
        onPress={openNavSettings}
        accessibilityRole="button"
        accessibilityLabel={t("money.nav.pick")}
        style={[
          bubble,
          {
            width: 52,
            height: 52,
            borderRadius: 26,
            alignItems: "center",
            justifyContent: "center",
          },
        ]}
      >
        <Icon name="sliders" size={20} color={colors.inkSoft} />
      </Press>
    </View>
  );
}

/** Fondo, borde y sombra compartidos por la barra y la burbuja de ajustes */
const bubble = {
  backgroundColor: colors.card,
  borderWidth: 1,
  borderColor: colors.line,
  elevation: 8,
  shadowColor: "#5A4A3A",
  shadowOpacity: 0.15,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 4 },
} as const;
