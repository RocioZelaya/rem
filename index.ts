// La tarea de fondo (SYN-01) tiene que definirse al cargar el bundle, antes de expo-router:
// cuando Android arranca rem sin pantalla para correrla, las rutas (y _layout) no se cargan.
import './src/features/notify/task';
// la tarea del servicio en primer plano (SYN-03), igual: el servicio la corre sin pantalla
import './src/features/notify/service';
import 'expo-router/entry';
