import { createRegistry } from '../shared/graphics-commands.js';

export function createCommands(api) {
  const tool = action => args => api.tool(action, args);
  const script = (method, ...keys) => async args => ({
    result: await api.script(method, null, ...keys.map(key => key ? args[key] : args)),
  });
  const layer = { name: 'string?', opacity: '0..100?' };
  const target = { id: 'layer ID' };
  const text = {
    text: 'string', size: 'px?', color: '#rrggbb?', font: 'family?', bold: 'boolean?',
    italic: 'boolean?', align: 'left|center|right?', x: 'px?', y: 'px?',
  };

  return createRegistry(add => {
    add('file.new', 'Create an RGB document', {
      name: 'string?', width: 'px?', height: 'px?', resolution: 'ppi?', background: 'white|black|transparent|#rrggbb?',
    }, tool('new_document'));
    add('file.overview', 'Describe the active document and selection', {}, api.overview);
    add('file.list', 'List open documents', {}, async () => ({ documents: await api.script('documents.list') }));
    add('file.export', 'Encode image bytes', {
      format: 'png|jpeg|webp|avif|tiff|bmp|gif|tga?', quality: '1..100?', scale: '0.01..16?', layer: 'layer ID?', trim: 'boolean?',
    }, script('documents.export', null));
    add('file.saveToCloud', 'Write a flattened PNG to cloud storage', { path: 'string?' }, a => api.saveToCloud(a.path));
    add('edit.undo', 'Undo the last change', {}, api.undo);
    add('edit.redo', 'Redo the last undone change', {}, api.redo);
    add('canvas.gradient', 'Fill a new pixel layer with a linear gradient', {
      ...layer, angle: 'degrees?', from: '#rrggbb?', to: '#rrggbb?', stops: '[{offset:0..1,color:"#rrggbb"}]?',
    }, tool('fill_gradient'));
    add('insert.rect', 'Draw a rectangle on a new pixel layer', {
      ...layer, x: 'px?', y: 'px?', width: 'px?', height: 'px?', radius: 'px?', fill: '#rrggbb?',
    }, tool('add_rect'));
    add('insert.text', 'Add editable point text', { ...layer, ...text }, tool('add_text_layer'));
    add('layer.list', 'List layers with IDs', {}, script('layers.list'));
    add('layer.create', 'Create a layer', {
      ...layer, kind: 'pixel|text|group|fill', color: '#rrggbb?', inside: 'group ID?', above: 'layer ID?',
    }, script('layers.create', null));
    add('layer.select', 'Select layers by ID', { ids: 'string[]' }, script('layers.select', 'ids'));
    add('layer.set', 'Rename, show, blend or move a layer', {
      ...target, ...layer, visible: 'boolean?', blendMode: 'string?', dx: 'px?', dy: 'px?',
    }, tool('set_layer'));
    add('layer.duplicate', 'Copy a layer', target, script('layers.duplicate', 'id'));
    add('layer.remove', 'Delete a layer', target, tool('remove_layer'));
    add('arrange.move', 'Reorder a layer', { ...target, where: 'top|bottom|up|down|{above|below|inside: layer ID}' },
      script('layers.arrange', 'id', 'where'));
    add('format.style', 'Set layer effects', { ...target, style: 'object' }, script('layers.setStyle', 'id', 'style'));
    add('format.text', 'Update editable text', { ...target, options: '{text?,size?,color?,font?}' }, script('layers.setText', 'id', 'options'));
    for (const filter of ['gaussian-blur', 'box-blur', 'median']) {
      add('filter.' + filter, 'Apply ' + filter + ' to the selected layer', { radius: 'px?' },
        params => api.script('commands.run', 'filter.apply.' + filter, { params }));
    }
    add('view.tool', 'Activate an editor tool', { tool: 'tool ID' }, ({ tool }) => {
      api.editor.setTool(tool);
      if (api.editor.tool !== tool) throw new Error(`Unknown tool: ${tool}`);
      return { tool };
    });
    add('view.zoom', 'Zoom around the viewport center', { zoom: 'positive ratio' }, ({ zoom }) => {
      if (!api.editor.hasDocument || !Number.isFinite(zoom) || zoom <= 0) throw new Error('An open document and positive zoom are required');
      api.editor.zoomAt(zoom);
      return { zoom: api.editor.zoom };
    });
    add('command.search', 'Find native editor commands', { query: 'string?', limit: '1..60?' }, tool('search_commands'));
    add('command.run', 'Run a native editor command', { id: 'native command ID', params: 'object?' }, tool('run_command'));
    add('command.script', 'Call a ScriptHost method', { method: 'string', args: 'array?' }, tool('script'));
  });
}
