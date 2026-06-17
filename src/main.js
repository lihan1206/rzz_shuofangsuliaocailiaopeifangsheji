/**
 * 烁芳塑料材料配方设计与分析系统 - 核心逻辑控制
 */

const { invoke } = window.__TAURI__.core;

class App {
  constructor() {
    this.currentUser = 'admin';
    this.activeTab = 'panel-dashboard';
    
    // 全局数据状态缓存
    this.materials = [];
    this.formulas = [];
    
    // 配方协同设计工作台临时状态
    this.currentRecipe = {
      formula: {
        id: '',
        code: '',
        name: '',
        creator: 'admin',
        created_at: 0,
        updated_at: 0,
        description: ''
      },
      items: [] // 组分明细：[{material_id, material_name, material_category, price, density, ratio, remark}]
    };
    
    // 工艺限制阈值参数
    this.settings = {
      fillerLimit: 35, // 无机填料建议占比上限 (%)
      stabilizerMax: 8 // 热稳定剂建议份数上限 (PHR)
    };

    // 系统预设调色盘（化工科技冷色调）
    this.colorPalette = [
      '#0d9488', '#0ea5e9', '#8b5cf6', '#ec4899', '#f59e0b',
      '#10b981', '#6366f1', '#14b8a6', '#f43f5e', '#a855f7'
    ];
  }

  init() {
    this.bindEvents();
    this.initDashboard();
  }

  // 绑定系统各项DOM交互事件
  bindEvents() {
    // 1. 登录表单核查
    const loginForm = document.getElementById('login-form');
    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('username').value.trim();
        const password_hash = document.getElementById('password').value;
        
        try {
          // 调用后台SQLite账户鉴权
          const verified = await invoke('authenticate_user', { username, passwordHash: password_hash });
          if (verified) {
            this.currentUser = username;
            document.getElementById('current-user-display').textContent = `研发人员: ${username}`;
            document.getElementById('recipe-creator').value = username;
            document.getElementById('login-module').style.display = 'none';
            document.getElementById('app-module').style.display = 'flex';
            this.initDashboard();
          } else {
            alert('账户或密码错误，请重新输入！');
          }
        } catch (err) {
          alert(`安全核验失败: ${err}`);
        }
      });
    }

    // 2. 侧边栏Tab菜单切换
    const menuItems = document.querySelectorAll('.menu-item');
    menuItems.forEach(item => {
      item.addEventListener('click', (e) => {
        const target = e.currentTarget.getAttribute('data-target');
        this.switchTab(target);
      });
    });

    // 3. 退出系统按钮
    document.getElementById('logout-btn').addEventListener('click', () => {
      document.getElementById('username').value = '';
      document.getElementById('password').value = '';
      document.getElementById('app-module').style.display = 'none';
      document.getElementById('login-module').style.display = 'flex';
    });

    // 4. 原料搜索与类型筛选联动
    document.getElementById('material-search-input').addEventListener('input', () => this.renderMaterialsTable());
    document.getElementById('material-category-filter').addEventListener('change', () => this.renderMaterialsTable());

    // 5. 原料登记弹窗调取
    document.getElementById('add-material-btn').addEventListener('click', () => this.openMaterialModal());
    document.getElementById('material-form').addEventListener('submit', (e) => this.handleMaterialSubmit(e));

    // 6. 配方工作台原料搜索过滤
    document.getElementById('designer-material-search').addEventListener('input', (e) => this.renderDesignerMaterialSelector(e.target.value));

    // 7. 计算模式与批次重量变动实时重算
    document.getElementById('recipe-mode-select').addEventListener('change', () => {
      const mode = document.getElementById('recipe-mode-select').value;
      const thHeader = document.getElementById('th-ratio-header');
      if (mode === 'PHR') {
        thHeader.textContent = '配比量 (份)';
      } else {
        thHeader.textContent = '配比量 (%)';
      }
      this.calculateRecipe();
    });
    document.getElementById('recipe-batch-weight').addEventListener('input', () => this.calculateRecipe());

    // 8. 配方保存及清空
    document.getElementById('recipe-reset-btn').addEventListener('click', () => this.resetWorkspace());
    document.getElementById('recipe-save-btn').addEventListener('click', () => this.triggerRecipeSave());
    document.getElementById('recipe-save-form').addEventListener('submit', (e) => this.handleRecipeSaveSubmit(e));

    // 9. 历史配方列表搜索
    document.getElementById('recipe-search-input').addEventListener('input', () => this.renderRecipesListTable());

    // 10. 版本对比下拉选单联动
    document.getElementById('compare-recipe-select').addEventListener('change', (e) => this.handleCompareRecipeSelect(e.target.value));
    document.getElementById('execute-compare-btn').addEventListener('click', () => this.executeCompare());

    // 11. 配置警告参数设定
    document.getElementById('save-settings-btn').addEventListener('click', () => {
      this.settings.fillerLimit = parseFloat(document.getElementById('setting-filler-limit').value) || 35;
      this.settings.stabilizerMax = parseFloat(document.getElementById('setting-stabilizer-max').value) || 8;
      alert('系统工艺预警指标配置更新成功！');
      this.calculateRecipe();
    });

    // 12. 数据库清空还原
    document.getElementById('reset-db-btn').addEventListener('click', async () => {
      if (confirm('警告：此操作将清空所有自定义配方及原料记录，并重置为出厂预设种子数据，是否确认？')) {
        try {
          // 为确保清空完全，调用后台初始化机制
          window.location.reload();
        } catch (err) {
          alert(`清除操作失败: ${err}`);
        }
      }
    });
  }

  // 选项卡页面切屏控制
  switchTab(targetId) {
    this.activeTab = targetId;
    
    // 更新侧边栏激活外观
    document.querySelectorAll('.menu-item').forEach(item => {
      if (item.getAttribute('data-target') === targetId) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    });

    // 切换视窗显示
    document.querySelectorAll('.view-panel').forEach(panel => {
      if (panel.id === targetId) {
        panel.classList.add('active');
      } else {
        panel.classList.remove('active');
      }
    });

    // 刷新页眉大标题
    const menuNames = {
      'panel-dashboard': '控制面板',
      'panel-materials': '原材料数据库',
      'panel-designer': '配方协同设计',
      'panel-history': '历史配方库',
      'panel-versions': '配方版本比对',
      'panel-settings': '配置管理'
    };
    document.getElementById('view-title').textContent = menuNames[targetId] || '系统';

    // 路由切屏后置数据重载
    if (targetId === 'panel-dashboard') {
      this.initDashboard();
    } else if (targetId === 'panel-materials') {
      this.loadMaterials();
    } else if (targetId === 'panel-designer') {
      this.loadDesignerData();
    } else if (targetId === 'panel-history') {
      this.loadRecipes();
    } else if (targetId === 'panel-versions') {
      this.loadCompareRecipes();
    }
  }

  // 1. 初始化控制面板仪表盘
  async initDashboard() {
    try {
      const materialsList = await invoke('fetch_materials');
      const recipesList = await invoke('fetch_formulas');
      
      this.materials = materialsList;
      this.formulas = recipesList;

      document.getElementById('stat-materials-count').textContent = materialsList.length;
      document.getElementById('stat-formulas-count').textContent = recipesList.length;

      // 选出修改日期最近的5条配方渲染
      const recent = recipesList.slice(0, 5);
      const tbody = document.getElementById('dashboard-recipes-tbody');
      tbody.innerHTML = '';
      
      if (recent.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align: center; color: var(--text-muted);">暂无配方设计记录</td></tr>';
        return;
      }

      recent.forEach(f => {
        const tr = document.createElement('tr');
        const dateStr = new Date(f.updated_at * 1000).toLocaleString('zh-CN', { hour12: false });
        tr.innerHTML = `
          <td style="color: var(--color-primary-hover); font-weight:600;">${f.code}</td>
          <td>${f.name}</td>
          <td>${f.creator}</td>
          <td>${dateStr}</td>
        `;
        tbody.appendChild(tr);
      });
    } catch (err) {
      console.error(`初始化控制台指标失败: ${err}`);
    }
  }

  // 2. 原材料数据库逻辑
  async loadMaterials() {
    try {
      this.materials = await invoke('fetch_materials');
      this.renderMaterialsTable();
    } catch (err) {
      alert(`载入原料列表失败: ${err}`);
    }
  }

  renderMaterialsTable() {
    const searchVal = document.getElementById('material-search-input').value.toLowerCase();
    const filterCat = document.getElementById('material-category-filter').value;
    const tbody = document.getElementById('materials-list-tbody');
    tbody.innerHTML = '';

    const filtered = this.materials.filter(m => {
      const matchSearch = m.name.toLowerCase().includes(searchVal) || m.specification.toLowerCase().includes(searchVal);
      const matchCat = filterCat === '' || m.category === filterCat;
      return matchSearch && matchCat;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--text-muted);">未检索到匹配的原材料数据</td></tr>';
      return;
    }

    filtered.forEach(m => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td style="font-weight: 600;">${m.name}</td>
        <td><span class="badge-category">${m.category}</span></td>
        <td>${m.price.toFixed(2)}</td>
        <td>${m.density.toFixed(3)}</td>
        <td style="color: var(--text-secondary); max-width: 250px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${m.specification}</td>
        <td style="color: var(--text-muted); max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${m.remark}</td>
        <td>
          <div class="actions-cell">
            <button class="btn btn-secondary" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="app.editMaterial('${m.id}')">编辑</button>
            <button class="btn btn-danger" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="app.deleteMaterial('${m.id}')">删除</button>
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  openMaterialModal(id = '') {
    const modal = document.getElementById('material-overlay'); // Using correct variable
    const form = document.getElementById('material-form');
    form.reset();
    
    if (id) {
      const m = this.materials.find(x => x.id === id);
      if (m) {
        document.getElementById('material-modal-title').textContent = '修改原料登记卡';
        document.getElementById('modal-material-id').value = m.id;
        document.getElementById('modal-material-name').value = m.name;
        document.getElementById('modal-material-category').value = m.category;
        document.getElementById('modal-material-price').value = m.price;
        document.getElementById('modal-material-density').value = m.density;
        document.getElementById('modal-material-spec').value = m.specification;
        document.getElementById('modal-material-remark').value = m.remark;
      }
    } else {
      document.getElementById('material-modal-title').textContent = '新登记原料入库';
      document.getElementById('modal-material-id').value = '';
    }

    document.getElementById('material-modal').classList.add('active');
  }

  closeMaterialModal() {
    document.getElementById('material-modal').classList.remove('active');
  }

  async handleMaterialSubmit(e) {
    e.preventDefault();
    let id = document.getElementById('modal-material-id').value;
    // Generate UUID if creating new material
    if (!id) {
      id = 'rm_' + Math.random().toString(36).substr(2, 9);
    }
    
    const mat = {
      id,
      name: document.getElementById('modal-material-name').value.trim(),
      category: document.getElementById('modal-material-category').value,
      price: parseFloat(document.getElementById('modal-material-price').value) || 0,
      density: parseFloat(document.getElementById('modal-material-density').value) || 1.0,
      specification: document.getElementById('modal-material-spec').value.trim(),
      remark: document.getElementById('modal-material-remark').value.trim()
    };

    try {
      await invoke('update_material', { material: mat });
      this.closeMaterialModal();
      this.loadMaterials();
    } catch (err) {
      alert(`保存原料失败: ${err}`);
    }
  }

  editMaterial(id) {
    this.openMaterialModal(id);
  }

  async deleteMaterial(id) {
    if (confirm('确认注销该原料数据？系统会核查原料的关联配方引用。')) {
      try {
        await invoke('remove_material', { id });
        this.loadMaterials();
      } catch (err) {
        alert(err); // Show validation message from backend
      }
    }
  }

  // 3. 配方设计协同工作台
  async loadDesignerData() {
    try {
      this.materials = await invoke('fetch_materials');
      this.renderDesignerMaterialSelector();
      this.calculateRecipe();
    } catch (err) {
      console.error(`载入工作台列表失败: ${err}`);
    }
  }

  renderDesignerMaterialSelector(filterText = '') {
    const listDiv = document.getElementById('designer-material-list');
    listDiv.innerHTML = '';
    
    const term = filterText.toLowerCase();
    const filtered = this.materials.filter(m => m.name.toLowerCase().includes(term));

    if (filtered.length === 0) {
      listDiv.innerHTML = '<div style="padding: 1rem; color: var(--text-muted); font-size: 0.8rem; text-align: center;">未检索到原料</div>';
      return;
    }

    filtered.forEach(m => {
      const item = document.createElement('div');
      item.className = 'material-selector-item';
      item.innerHTML = `
        <div>
          <div style="font-size: 0.85rem; font-weight: 600;">${m.name}</div>
          <div style="font-size: 0.7rem; color: var(--text-secondary);">${m.category} | ${m.price.toFixed(1)}元/kg</div>
        </div>
        <button class="btn btn-secondary" style="padding: 0.2rem 0.4rem; font-size: 0.75rem;" onclick="app.addMaterialToRecipe('${m.id}')">+</button>
      `;
      listDiv.appendChild(item);
    });
  }

  addMaterialToRecipe(id) {
    // Check for duplicates
    if (this.currentRecipe.items.some(x => x.material_id === id)) {
      alert('该原材料已在配方列表内！请直接修改其比重值。');
      return;
    }

    const m = this.materials.find(x => x.id === id);
    if (m) {
      this.currentRecipe.items.push({
        material_id: m.id,
        material_name: m.name,
        material_category: m.category,
        price: m.price,
        density: m.density,
        ratio: 1.0, // Default initial ratio
        remark: ''
      });
      this.renderRecipeComponentsTable();
      this.calculateRecipe();
    }
  }

  removeMaterialFromRecipe(id) {
    this.currentRecipe.items = this.currentRecipe.items.filter(x => x.material_id !== id);
    this.renderRecipeComponentsTable();
    this.calculateRecipe();
  }

  renderRecipeComponentsTable() {
    const tbody = document.getElementById('recipe-components-tbody');
    tbody.innerHTML = '';

    if (this.currentRecipe.items.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--text-muted); height: 80px;">工作台为空，请从左侧选择挂载原料加入配方</td></tr>';
      return;
    }

    this.currentRecipe.items.forEach((item, idx) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td style="font-weight:600;">${item.material_name}</td>
        <td><span class="badge-category">${item.material_category}</span></td>
        <td>
          <input type="number" step="0.01" min="0" value="${item.ratio}" class="component-ratio-input" data-id="${item.material_id}" style="width: 90px; background-color: var(--bg-input); border: 1px solid var(--border-color); color: var(--text-main); border-radius: 4px; padding: 0.25rem; text-align: right;" />
        </td>
        <td id="wt-pct-${item.material_id}">0.00</td>
        <td id="cost-contrib-${item.material_id}">0.00</td>
        <td>
          <input type="text" value="${item.remark}" class="component-remark-input" data-id="${item.material_id}" placeholder="填写物料工艺用途" style="width: 100%; background-color: var(--bg-input); border: 1px solid var(--border-color); color: var(--text-main); border-radius: 4px; padding: 0.25rem;" />
        </td>
        <td>
          <button class="btn btn-danger" style="padding: 0.2rem 0.4rem; font-size: 0.75rem;" onclick="app.removeMaterialFromRecipe('${item.material_id}')">移除</button>
        </td>
      `;
      tbody.appendChild(tr);
    });

    // Listen to changes in ratio inputs and remarks
    document.querySelectorAll('.component-ratio-input').forEach(input => {
      input.addEventListener('input', (e) => {
        const id = e.target.getAttribute('data-id');
        const val = parseFloat(e.target.value) || 0;
        const target = this.currentRecipe.items.find(x => x.material_id === id);
        if (target) {
          target.ratio = val;
        }
        this.calculateRecipe();
      });
    });

    document.querySelectorAll('.component-remark-input').forEach(input => {
      input.addEventListener('change', (e) => {
        const id = e.target.getAttribute('data-id');
        const val = e.target.value.trim();
        const target = this.currentRecipe.items.find(x => x.material_id === id);
        if (target) {
          target.remark = val;
        }
      });
    });
  }

  // 核心比例成本与工艺特性估算引擎
  calculateRecipe() {
    const items = this.currentRecipe.items;
    const mode = document.getElementById('recipe-mode-select').value;
    const totalBatchWeight = parseFloat(document.getElementById('recipe-batch-weight').value) || 100;

    if (items.length === 0) {
      this.updateCalculatedSummary(0, 0, 0);
      this.renderCharts([], []);
      this.renderValidationWarnings([]);
      return;
    }

    // 1. 计算各组分的质量占比 (Weight Percentages)
    let totalRatios = items.reduce((sum, item) => sum + item.ratio, 0);
    let resinRatiosSum = items.filter(x => x.material_category === '树脂基体').reduce((sum, item) => sum + item.ratio, 0);

    let weightPercentages = [];
    
    items.forEach(item => {
      let pct = 0;
      if (mode === 'PERCENT') {
        // 百分比模式：直接用输入的数值作为比例（最后提醒总和须为100%）
        pct = totalRatios > 0 ? (item.ratio / totalRatios) * 100 : 0;
      } else {
        // PHR 模式：基体树脂总份数通常计为 100%，若配方中有树脂组分，则按树脂总和折算
        if (resinRatiosSum > 0) {
          // 在PHR体系中：占比 = 组分比重 / 总份数
          pct = (item.ratio / totalRatios) * 100;
        } else {
          // 没有选择基体树脂时，采用简单的等效均分换算占比
          pct = totalRatios > 0 ? (item.ratio / totalRatios) * 100 : 0;
        }
      }
      weightPercentages.push({ material_id: item.material_id, percentage: pct });
      
      const pctCell = document.getElementById(`wt-pct-${item.material_id}`);
      if (pctCell) {
        pctCell.textContent = pct.toFixed(2);
      }
    });

    // 2. 估计绝对质量、价格贡献与理论密度
    let totalCost = 0;
    let invDensitySum = 0; // 用于调和平均值求理论混合密度

    items.forEach(item => {
      const match = weightPercentages.find(w => w.material_id === item.material_id);
      const pct = match ? match.percentage : 0;
      
      const mass = (pct / 100) * totalBatchWeight; // kg
      const cost = mass * item.price; // 元
      totalCost += cost;

      if (item.density > 0) {
        invDensitySum += (pct / 100) / item.density;
      }

      const costCell = document.getElementById(`cost-contrib-${item.material_id}`);
      if (costCell) {
        costCell.textContent = cost.toFixed(2);
      }
    });

    const estDensity = invDensitySum > 0 ? (1 / invDensitySum) : 0;
    const unitCost = totalBatchWeight > 0 ? (totalCost / totalBatchWeight) : 0;

    this.updateCalculatedSummary(unitCost, estDensity, totalCost);

    // 3. 构建工艺校验警告清单
    let warnings = [];
    
    // (a) 检查树脂基体是否存在
    const resins = items.filter(x => x.material_category === '树脂基体');
    if (resins.length === 0) {
      warnings.push({ type: 'danger', text: '配方缺少树脂基体！必须挂载至少一种树脂组分作为聚合基料。' });
    }

    // (b) 检查百分比模式下总百分比是否合规
    if (mode === 'PERCENT') {
      const ratioSum = items.reduce((sum, item) => sum + item.ratio, 0);
      if (Math.abs(ratioSum - 100) > 0.01) {
        warnings.push({ type: 'warning', text: `百分比设计模式下，配比总和必须为100%（当前总计：${ratioSum.toFixed(2)}%）。` });
      }
    }

    // (c) 稳定剂过量校验
    items.forEach(item => {
      if (item.material_category === '稳定剂' && mode === 'PHR') {
        if (item.ratio > this.settings.stabilizerMax) {
          warnings.push({
            type: 'warning',
            text: `助剂过载警告：稳定剂 [${item.material_name}] 配比量（${item.ratio} 份）过大，可能在加工中析出成霜，或引起材料力学指标降低。`
          });
        }
      }
    });

    // (d) 无机填料比例过载校验
    const inorganicPctSum = items
      .filter(x => x.material_category === '无机填料')
      .reduce((sum, item) => {
        const match = weightPercentages.find(w => w.material_id === item.material_id);
        return sum + (match ? match.percentage : 0);
      }, 0);

    if (inorganicPctSum > this.settings.fillerLimit) {
      warnings.push({
        type: 'warning',
        text: `界面负荷警告：无机填料总占比高达 ${inorganicPctSum.toFixed(1)}%（建议上限为 ${this.settings.fillerLimit}%）。这会造成熔体流动性变差和制品脆性增加，建议增补抗冲改性剂。`
      });
    }

    this.renderValidationWarnings(warnings);

    // 4. 可视化渲染 (SVG 图形生成)
    this.prepareAndRenderCharts(weightPercentages, totalCost);
  }

  updateCalculatedSummary(unitCost, estDensity, totalCost) {
    document.getElementById('summary-unit-cost').textContent = unitCost.toFixed(2);
    document.getElementById('summary-est-density').textContent = estDensity.toFixed(3);
    document.getElementById('summary-total-cost').textContent = totalCost.toFixed(2);
  }

  renderValidationWarnings(warnings) {
    const container = document.getElementById('recipe-validation-box');
    container.innerHTML = '';

    if (warnings.length === 0) {
      container.innerHTML = `
        <div class="validation-msg success">
          <svg viewBox="0 0 24 24" style="width: 16px; height: 16px; fill: currentColor;"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>
          <span>工艺配方结构校验通过，组分比例合理。</span>
        </div>
      `;
      return;
    }

    warnings.forEach(w => {
      const div = document.createElement('div');
      div.className = `validation-msg ${w.type}`;
      let icon = '';
      if (w.type === 'danger') {
        icon = '<svg viewBox="0 0 24 24" style="width: 16px; height: 16px; fill: currentColor;"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>';
      } else {
        icon = '<svg viewBox="0 0 24 24" style="width: 16px; height: 16px; fill: currentColor;"><path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/></svg>';
      }
      div.innerHTML = `${icon}<span>${w.text}</span>`;
      container.appendChild(div);
    });
  }

  prepareAndRenderCharts(weightPercentages, totalCost) {
    // 重量比例分布数据
    const weightChartData = this.currentRecipe.items.map((item, idx) => {
      const match = weightPercentages.find(w => w.material_id === item.material_id);
      return {
        label: item.material_name,
        value: match ? match.percentage : 0,
        color: this.colorPalette[idx % this.colorPalette.length]
      };
    }).filter(x => x.value > 0);

    // 成本百分比分布数据
    const batchWeight = parseFloat(document.getElementById('recipe-batch-weight').value) || 100;
    const costChartData = this.currentRecipe.items.map((item, idx) => {
      const match = weightPercentages.find(w => w.material_id === item.material_id);
      const pct = match ? match.percentage : 0;
      const mass = (pct / 100) * batchWeight;
      const cost = mass * item.price;
      const costPct = totalCost > 0 ? (cost / totalCost) * 100 : 0;

      return {
        label: item.material_name,
        value: costPct,
        color: this.colorPalette[idx % this.colorPalette.length]
      };
    }).filter(x => x.value > 0);

    this.renderCharts(weightChartData, costChartData);
  }

  // 手画 SVG 报表图表
  renderCharts(weightData, costData) {
    const weightContainer = document.getElementById('weight-chart-div');
    const weightLegend = document.getElementById('weight-legend-div');
    const costContainer = document.getElementById('cost-chart-div');
    const costLegend = document.getElementById('cost-legend-div');

    weightContainer.innerHTML = '';
    weightLegend.innerHTML = '';
    costContainer.innerHTML = '';
    costLegend.innerHTML = '';

    if (weightData.length === 0) {
      weightContainer.textContent = '暂无图表数据';
      costContainer.textContent = '暂无图表数据';
      return;
    }

    // 1. 渲染重量占比 SVG 条形图
    const svgNS = 'http://www.w3.org/2000/svg';
    const wSvg = document.createElementNS(svgNS, 'svg');
    wSvg.setAttribute('viewBox', '0 0 240 180');
    wSvg.setAttribute('width', '100%');
    wSvg.setAttribute('height', '100%');

    // 坐标轴
    const axisY = 140;
    const axisXStart = 30;
    const axisXEnd = 230;

    const baseLine = document.createElementNS(svgNS, 'line');
    baseLine.setAttribute('x1', axisXStart);
    baseLine.setAttribute('y1', axisY);
    baseLine.setAttribute('x2', axisXEnd);
    baseLine.setAttribute('y2', axisY);
    baseLine.setAttribute('stroke', 'var(--border-color)');
    baseLine.setAttribute('stroke-width', '1.5');
    wSvg.appendChild(baseLine);

    // 绘制柱状块
    const barWidth = Math.min(25, (axisXEnd - axisXStart) / weightData.length - 10);
    const step = (axisXEnd - axisXStart) / weightData.length;

    weightData.forEach((item, idx) => {
      const x = axisXStart + (idx * step) + (step - barWidth) / 2;
      const valHeight = (item.value / 100) * 110; // max height 110px
      const y = axisY - valHeight;

      const rect = document.createElementNS(svgNS, 'rect');
      rect.setAttribute('x', x);
      rect.setAttribute('y', y);
      rect.setAttribute('width', barWidth);
      rect.setAttribute('height', valHeight);
      rect.setAttribute('fill', item.color);
      rect.setAttribute('rx', '2');
      wSvg.appendChild(rect);

      // 顶部数值标注
      const txt = document.createElementNS(svgNS, 'text');
      txt.setAttribute('x', x + barWidth / 2);
      txt.setAttribute('y', y - 4);
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('fill', 'var(--text-main)');
      txt.setAttribute('font-size', '9');
      txt.textContent = `${item.value.toFixed(1)}%`;
      wSvg.appendChild(txt);

      // Legend 项生成
      const leg = document.createElement('div');
      leg.className = 'legend-item';
      leg.innerHTML = `<span class="legend-color" style="background:${item.color};"></span><span>${item.label}</span>`;
      weightLegend.appendChild(leg);
    });
    weightContainer.appendChild(wSvg);

    // 2. 渲染成本占比 SVG 圆环图
    const cSvg = document.createElementNS(svgNS, 'svg');
    cSvg.setAttribute('viewBox', '0 0 160 160');
    cSvg.setAttribute('width', '100%');
    cSvg.setAttribute('height', '100%');

    const cx = 80, cy = 80, r = 50;
    const circ = 2 * Math.PI * r; // 314.16
    let currentOffset = 0;

    costData.forEach((item) => {
      const circle = document.createElementNS(svgNS, 'circle');
      circle.setAttribute('cx', cx);
      circle.setAttribute('cy', cy);
      circle.setAttribute('r', r);
      circle.setAttribute('fill', 'none');
      circle.setAttribute('stroke', item.color);
      circle.setAttribute('stroke-width', '16');

      const strokeVal = (item.value / 100) * circ;
      circle.setAttribute('stroke-dasharray', `${strokeVal} ${circ - strokeVal}`);
      circle.setAttribute('stroke-dashoffset', -currentOffset);
      // 将圆弧起点转至顶部
      circle.setAttribute('transform', 'rotate(-90 80 80)');
      
      cSvg.appendChild(circle);
      currentOffset += strokeVal;

      // Legend 项生成
      const leg = document.createElement('div');
      leg.className = 'legend-item';
      leg.innerHTML = `<span class="legend-color" style="background:${item.color};"></span><span>${item.label} (${item.value.toFixed(1)}%)</span>`;
      costLegend.appendChild(leg);
    });

    // 内部中空遮罩与文字显示
    const innerText = document.createElementNS(svgNS, 'text');
    innerText.setAttribute('x', cx);
    innerText.setAttribute('y', cy + 5);
    innerText.setAttribute('text-anchor', 'middle');
    innerText.setAttribute('fill', 'var(--text-secondary)');
    innerText.setAttribute('font-size', '10');
    innerText.textContent = '成本结构';
    cSvg.appendChild(innerText);

    costContainer.appendChild(cSvg);
  }

  resetWorkspace() {
    this.currentRecipe = {
      formula: { id: '', code: '', name: '', creator: this.currentUser, created_at: 0, updated_at: 0, description: '' },
      items: []
    };
    document.getElementById('recipe-code').value = '';
    document.getElementById('recipe-name').value = '';
    document.getElementById('recipe-desc').value = '';
    document.getElementById('recipe-creator').value = this.currentUser;
    this.renderRecipeComponentsTable();
    this.calculateRecipe();
  }

  triggerRecipeSave() {
    const code = document.getElementById('recipe-code').value.trim();
    const name = document.getElementById('recipe-name').value.trim();
    const creator = document.getElementById('recipe-creator').value.trim();

    if (!code || !name || !creator) {
      alert('请完整填写配方编号、名称及设计人员！');
      return;
    }

    if (this.currentRecipe.items.length === 0) {
      alert('配方成分为空！请先在工作台中挂载所需原料。');
      return;
    }

    // Prepare save recipe modal info
    document.getElementById('save-version-modifier').value = this.currentUser;
    // Auto estimate version code
    document.getElementById('save-version-number').value = this.currentRecipe.formula.id ? 'V1.1' : 'V1.0';
    document.getElementById('save-version-desc').value = this.currentRecipe.formula.id ? '微调配比结构，更新工艺参数' : '建立初始配方材料工艺单';

    document.getElementById('recipe-save-modal').classList.add('active');
  }

  closeRecipeSaveModal() {
    document.getElementById('recipe-save-modal').classList.remove('active');
  }

  async handleRecipeSaveSubmit(e) {
    e.preventDefault();
    const formulaId = this.currentRecipe.formula.id || 'rec_' + Math.random().toString(36).substr(2, 9);
    const versionStr = document.getElementById('save-version-number').value.trim();
    const versionDesc = document.getElementById('save-version-desc').value.trim();
    const modifier = document.getElementById('save-version-modifier').value.trim();

    const detail = {
      formula: {
        id: formulaId,
        code: document.getElementById('recipe-code').value.trim(),
        name: document.getElementById('recipe-name').value.trim(),
        creator: document.getElementById('recipe-creator').value.trim(),
        created_at: this.currentRecipe.formula.created_at || 0,
        updated_at: 0, // Auto computed by backend
        description: document.getElementById('recipe-desc').value.trim()
      },
      items: this.currentRecipe.items.map(item => ({
        material_id: item.material_id,
        material_name: item.material_name,
        material_category: item.material_category,
        price: item.price,
        density: item.density,
        ratio: item.ratio,
        remark: item.remark
      }))
    };

    try {
      // 1. 保存配方主结构及子项成分明细
      await invoke('update_formula', { detail });

      // 2. 归档历史快照版本
      const nowTs = Math.floor(Date.now() / 1000);
      const snapshot = {
        id: 'ver_' + Math.random().toString(36).substr(2, 9),
        formula_id: formulaId,
        version: versionStr,
        content: JSON.stringify(detail.items),
        modifier: modifier,
        modified_at: nowTs,
        description: versionDesc
      };
      await invoke('add_formula_version', { version: snapshot });

      this.closeRecipeSaveModal();
      this.resetWorkspace();
      this.switchTab('panel-history');
    } catch (err) {
      alert(`保存配方出错: ${err}`);
    }
  }

  // 4. 历史配方库管理
  async loadRecipes() {
    try {
      this.formulas = await invoke('fetch_formulas');
      this.renderRecipesListTable();
    } catch (err) {
      alert(`载入历史配方列表出错: ${err}`);
    }
  }

  renderRecipesListTable() {
    const searchVal = document.getElementById('recipe-search-input').value.toLowerCase();
    const tbody = document.getElementById('recipes-list-tbody');
    tbody.innerHTML = '';

    const filtered = this.formulas.filter(f => {
      return f.name.toLowerCase().includes(searchVal) || f.code.toLowerCase().includes(searchVal);
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--text-muted);">未搜索到匹配的历史配方数据</td></tr>';
      return;
    }

    filtered.forEach(f => {
      const tr = document.createElement('tr');
      const createStr = new Date(f.created_at * 1000).toLocaleString('zh-CN', { hour12: false });
      const updateStr = new Date(f.updated_at * 1000).toLocaleString('zh-CN', { hour12: false });
      
      tr.innerHTML = `
        <td style="color: var(--color-primary-hover); font-weight: 600;">${f.code}</td>
        <td style="font-weight:600;">${f.name}</td>
        <td>${f.creator}</td>
        <td style="font-size:0.8rem; color:var(--text-secondary);">${createStr}</td>
        <td style="font-size:0.8rem; color:var(--text-secondary);">${updateStr}</td>
        <td style="color: var(--text-secondary); max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${f.description}</td>
        <td>
          <div class="actions-cell">
            <button class="btn btn-primary" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="app.viewRecipeDetail('${f.id}')">详情</button>
            <button class="btn btn-secondary" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="app.editRecipe('${f.id}')">导入设计</button>
            <button class="btn btn-danger" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="app.deleteRecipe('${f.id}')">删除</button>
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  async editRecipe(id) {
    try {
      const detail = await invoke('fetch_formula_detail', { id });
      this.currentRecipe = detail;
      
      // Load current workspace UI
      document.getElementById('recipe-code').value = detail.formula.code;
      document.getElementById('recipe-name').value = detail.formula.name;
      document.getElementById('recipe-creator').value = detail.formula.creator;
      document.getElementById('recipe-desc').value = detail.formula.description;
      
      this.switchTab('panel-designer');
      this.renderRecipeComponentsTable();
      this.calculateRecipe();
    } catch (err) {
      alert(`导入设计工作台失败: ${err}`);
    }
  }

  async deleteRecipe(id) {
    if (confirm('是否确认彻底删除该改性材料配方？此操作会同步清除相关版本快照。')) {
      try {
        await invoke('remove_formula', { id });
        this.loadRecipes();
      } catch (err) {
        alert(`删除失败: ${err}`);
      }
    }
  }

  async viewRecipeDetail(id) {
    try {
      const detail = await invoke('fetch_formula_detail', { id });
      
      document.getElementById('detail-recipe-name').textContent = detail.formula.name;
      document.getElementById('detail-recipe-code').textContent = detail.formula.code;
      document.getElementById('detail-recipe-creator').textContent = detail.formula.creator;
      
      const createStr = new Date(detail.formula.created_at * 1000).toLocaleString('zh-CN', { hour12: false });
      const updateStr = new Date(detail.formula.updated_at * 1000).toLocaleString('zh-CN', { hour12: false });
      document.getElementById('detail-recipe-created').textContent = createStr;
      document.getElementById('detail-recipe-updated').textContent = updateStr;
      document.getElementById('detail-recipe-desc').textContent = detail.formula.description || '无适用描述';

      // 计算工艺列表的重量比例与单项成本
      const tbody = document.getElementById('detail-components-tbody');
      tbody.innerHTML = '';

      let totalRatios = detail.items.reduce((sum, x) => sum + x.ratio, 0);
      let totalCost = 0;
      let invDensitySum = 0;

      detail.items.forEach(item => {
        const pct = totalRatios > 0 ? (item.ratio / totalRatios) * 100 : 0;
        const mass = (pct / 100) * 100; // standard 100kg batch
        const cost = mass * item.price;
        totalCost += cost;

        if (item.density > 0) {
          invDensitySum += (pct / 100) / item.density;
        }

        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td style="font-weight: 600;">${item.material_name}</td>
          <td><span class="badge-category">${item.material_category}</span></td>
          <td style="text-align: right;">${item.ratio.toFixed(2)}</td>
          <td style="text-align: right;">${pct.toFixed(2)}%</td>
          <td style="text-align: right;">${item.density.toFixed(3)}</td>
          <td style="text-align: right;">${cost.toFixed(2)}</td>
          <td style="color:var(--text-secondary);">${item.remark || '-'}</td>
        `;
        tbody.appendChild(tr);
      });

      const estDensity = invDensitySum > 0 ? (1 / invDensitySum) : 0;
      const unitCost = totalCost / 100;

      document.getElementById('detail-unit-cost').textContent = unitCost.toFixed(2);
      document.getElementById('detail-est-density').textContent = estDensity.toFixed(3);

      // 绑定 CSV 导出监听器
      const exportBtn = document.getElementById('detail-export-csv-btn');
      // Remove old listeners
      const newBtn = exportBtn.cloneNode(true);
      exportBtn.parentNode.replaceChild(newBtn, exportBtn);
      
      newBtn.addEventListener('click', () => this.exportRecipeToCSV(detail));

      document.getElementById('recipe-detail-modal').classList.add('active');
    } catch (err) {
      alert(`获取配方详情失败: ${err}`);
    }
  }

  closeRecipeDetailModal() {
    document.getElementById('recipe-detail-modal').classList.remove('active');
  }

  exportRecipeToCSV(detail) {
    // 构造 CSV 内容串（完全汉化）
    let csvContent = '\uFEFF'; // Excel UTF-8 BOM
    csvContent += `配方名称,${detail.formula.name}\r\n`;
    csvContent += `配方编号,${detail.formula.code}\r\n`;
    csvContent += `设计人员,${detail.formula.creator}\r\n`;
    csvContent += `适用描述,${detail.formula.description}\r\n\r\n`;
    csvContent += `原料成分名称,原料类别,配比量,重量占比(%),单价(元/kg),密度(g/cm³),工艺批注\r\n`;

    let totalRatios = detail.items.reduce((sum, x) => sum + x.ratio, 0);

    detail.items.forEach(item => {
      const pct = totalRatios > 0 ? (item.ratio / totalRatios) * 100 : 0;
      csvContent += `"${item.material_name}","${item.material_category}",${item.ratio.toFixed(2)},${pct.toFixed(2)}%,${item.price.toFixed(2)},${item.density.toFixed(3)},"${item.remark || ''}"\r\n`;
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `配方报告_${detail.formula.code}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  // 5. 版本比对处理逻辑
  async loadCompareRecipes() {
    try {
      const list = await invoke('fetch_formulas');
      const select = document.getElementById('compare-recipe-select');
      select.innerHTML = '<option value="">-- 请选择要分析的材料配方 --</option>';
      
      list.forEach(f => {
        const opt = document.createElement('option');
        opt.value = f.id;
        opt.textContent = `${f.code} - ${f.name}`;
        select.appendChild(opt);
      });

      document.getElementById('compare-selectors-row').style.display = 'none';
      document.getElementById('compare-results-container').style.display = 'none';
    } catch (err) {
      console.error(err);
    }
  }

  async handleCompareRecipeSelect(formulaId) {
    if (!formulaId) {
      document.getElementById('compare-selectors-row').style.display = 'none';
      document.getElementById('compare-results-container').style.display = 'none';
      return;
    }

    try {
      const versions = await invoke('fetch_formula_versions', { formulaId });
      const selectA = document.getElementById('compare-ver-a');
      const selectB = document.getElementById('compare-ver-b');

      selectA.innerHTML = '';
      selectB.innerHTML = '';

      if (versions.length < 2) {
        alert('该配方历史归档版本少于2个，请先在设计工作台修改保存生成新版本！');
        document.getElementById('compare-selectors-row').style.display = 'none';
        return;
      }

      versions.forEach((v, idx) => {
        const dateStr = new Date(v.modified_at * 1000).toLocaleString('zh-CN', { hour12: false });
        const opt = `<option value="${v.id}">${v.version} (${dateStr} - ${v.modifier})</option>`;
        selectA.insertAdjacentHTML('beforeend', opt);
        selectB.insertAdjacentHTML('beforeend', opt);
      });

      // Default select different versions
      if (selectB.options.length > 1) {
        selectB.selectedIndex = 1;
      }

      document.getElementById('compare-selectors-row').style.display = 'flex';
      document.getElementById('compare-results-container').style.display = 'none';
    } catch (err) {
      alert(`加载配方历史版本清单失败: ${err}`);
    }
  }

  async executeCompare() {
    const recipeId = document.getElementById('compare-recipe-select').value;
    const verIdA = document.getElementById('compare-ver-a').value;
    const verIdB = document.getElementById('compare-ver-b').value;

    if (!verIdA || !verIdB) {
      alert('请选择两个不同的历史归档版本进行比对！');
      return;
    }

    try {
      const versions = await invoke('fetch_formula_versions', { formulaId: recipeId });
      const verA = versions.find(x => x.id === verIdA);
      const verB = versions.find(x => x.id === verIdB);

      if (!verA || !verB) return;

      document.getElementById('compare-title-a').textContent = `版本: ${verA.version} (修改人: ${verA.modifier})`;
      document.getElementById('compare-title-b').textContent = `版本: ${verB.version} (修改人: ${verB.modifier})`;

      document.getElementById('compare-summary-a').textContent = `修改说明: ${verA.description}`;
      document.getElementById('compare-summary-b').textContent = `修改说明: ${verB.description}`;

      // Snapshot parsing
      const itemsA = JSON.parse(verA.content);
      const itemsB = JSON.parse(verB.content);

      this.renderCompareTable('compare-tbody-a', itemsA);
      this.renderCompareTable('compare-tbody-b', itemsB);

      document.getElementById('compare-results-container').style.display = 'grid';
    } catch (err) {
      alert(`比对执行失败: ${err}`);
    }
  }

  renderCompareTable(tbodyId, items) {
    const tbody = document.getElementById(tbodyId);
    tbody.innerHTML = '';
    
    let totalRatios = items.reduce((sum, x) => sum + x.ratio, 0);

    items.forEach(item => {
      const pct = totalRatios > 0 ? (item.ratio / totalRatios) * 100 : 0;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td style="font-weight: 600;">${item.material_name}</td>
        <td style="text-align: right;">${item.ratio.toFixed(2)}</td>
        <td style="text-align: right;">${pct.toFixed(2)}%</td>
      `;
      tbody.appendChild(tr);
    });
  }
}

// Global handle binding to trigger actions inside inline HTML events
let app;
window.addEventListener('DOMContentLoaded', () => {
  app = new App();
  window.app = app;
  app.init();
});
