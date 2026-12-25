import { mergeConfig } from 'vite';
import base from '../../../../vite.config';
// Seven page servers at a time share one node_modules: each needs a store of its own.
export default mergeConfig(base, { cacheDir: 'temp/tools/out/moods/.vite', server: { hmr: false, watch: { ignored: ['**/temp/tools/out/**'] } } });
