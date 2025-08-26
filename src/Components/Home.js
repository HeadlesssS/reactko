import React, { useEffect, useRef, useState, useMemo } from 'react'
import Chart from 'chart.js/auto';
import './Home.css';

function Home() {
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const revenueRef = useRef(null);
  const statusRef = useRef(null);
  const topProductsRef = useRef(null);

  // keep chart instances so we can destroy them on updates
  const revenueChart = useRef(null);
  const statusChart = useRef(null);
  const topProductsChart = useRef(null);

  // additional charts
  const ordersChart = useRef(null);
  const aovChart = useRef(null);
  const stockChart = useRef(null);

  const ordersTrendRef = useRef(null);
  const aovRef = useRef(null);
  const stockRef = useRef(null);

  useEffect(() => {
    const token = localStorage.getItem("access_token");
    fetch("https://ecommerce.techtrendo.com/api/products/", {
      headers: {
        'Authorization': `Bearer ${token}`
      },
    })
      .then(res => res.json())
      .then(data => {
        let arr = [];
        if (Array.isArray(data)) arr = data;
        else if (data && Array.isArray(data.results)) arr = data.results;
        setProducts(arr);
        console.log('Fetched products:', arr);
      })
      .catch(() => setProducts([]));
  }, []);

  useEffect(() => {
  const token = localStorage.getItem("access_token");
    fetch("https://ecommerce.techtrendo.com/api/orders/", {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    })
      .then((res) => {
        if (!res.ok) throw new Error("Unauthorized or error fetching orders");
        return res.json();
      })
      .then((data) => {
        if (Array.isArray(data)) setOrders(data);
        else setOrders([]);
      })
  }, []);



// NOTE: individual chart useEffects for `lineRef` and `chartRef` were removed.


  // Fetch products and orders in parallel
  useEffect(() => {
    let mounted = true;
    const token = localStorage.getItem('access_token');
    setLoading(true);
    setError(null);

    Promise.all([
      fetch('https://ecommerce.techtrendo.com/api/products/', { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) } }),
      fetch('https://ecommerce.techtrendo.com/api/orders/', { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) } }),
      fetch('https://ecommerce.techtrendo.com/api/categories/', { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) } })
    ])
      .then(async ([prodRes, orderRes, catRes]) => {
        // handle non-ok responses gracefully
        if (!orderRes.ok) throw new Error('Unable to fetch orders');

        const prodData = await prodRes.json().catch(() => []);
        const orderData = await orderRes.json().catch(() => []);
        const catData = await catRes.json().catch(() => []);

        const normalize = (d) => {
          if (!d) return [];
          if (Array.isArray(d)) return d;
          if (d && Array.isArray(d.results)) return d.results;
          return [];
        };

        if (mounted) {
          setProducts(normalize(prodData));
          setOrders(normalize(orderData));
          setLoading(false);
        }
      })
      .catch((err) => {
        console.error('Dashboard fetch error', err);
        if (mounted) {
          setError(err.message || 'Error loading dashboard data');
          setLoading(false);
        }
      });

    return () => { mounted = false };
  }, []);

  // KPIs (memoized)
  const kpis = useMemo(() => {
    const totalOrders = Array.isArray(orders) ? orders.length : 0;
    const totalProducts = Array.isArray(products) ? products.length : 0;
    const pendingOrders = orders.filter && orders.filter(o => o.status === 'pending').length || 0;
    const lowStock = products.filter && products.filter(p => typeof p.stock === 'number' && p.stock <= 10).length || 0;
    const totalRevenue = orders.reduce((sum, o) => {
      const amt = parseFloat(o.total_amount || 0) || 0;
      // treat completed orders as revenue
      if ((o.status === 'completed' || o.is_paid || o.paid) && !isNaN(amt)) return sum + amt;
      return sum;
    }, 0);

    return { totalOrders, totalProducts, pendingOrders, lowStock, totalRevenue };
  }, [orders, products]);

  // Prepare revenue trend: group by date (YYYY-MM-DD)
  const revenueByDate = useMemo(() => {
    const map = new Map();
    orders.forEach(o => {
      const date = o.created_at ? (new Date(o.created_at)).toISOString().slice(0, 10) : 'unknown';
      const amt = parseFloat(o.total_amount || 0) || 0;
      if (o.status !== 'completed') return; // only completed orders contribute to revenue trend
      map.set(date, (map.get(date) || 0) + amt);
    });
    // sort keys
    const entries = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    return entries;
  }, [orders]);

  // Order status distribution
  const statusDistribution = useMemo(() => {
    const counts = { pending: 0, processing: 0, completed: 0, other: 0 };
    orders.forEach(o => {
      if (o.status === 'pending') counts.pending++;
      else if (o.status === 'processing') counts.processing++;
      else if (o.status === 'completed') counts.completed++;
      else counts.other++;
    });
    return counts;
  }, [orders]);

  // Top selling products: aggregate order items quantities
  const topProducts = useMemo(() => {
    const productMap = new Map();
    // build id->name map from products list
    const idToName = {};
    products.forEach(p => { idToName[p.id] = p.name || p.title || `${p.id}` });

    orders.forEach(o => {
      if (!Array.isArray(o.items)) return;
      o.items.forEach(item => {
        // Normalize product identifier and name. item.product may be an id, string, or an object.
        let pid = undefined;
        let name = undefined;

        const prodField = item.product;
        if (prodField && typeof prodField === 'object') {
          pid = prodField.id || prodField._id || prodField.product_id || prodField.sku || JSON.stringify(prodField);
          name = item.name || item.title || prodField.name || prodField.title || idToName[prodField.id];
        } else {
          pid = item.product || item.product_id || item.productId || item.id;
          name = item.name || item.title || idToName[pid];
        }

        // Fallbacks
        if (!name) name = pid ? `#${pid}` : (item.name || item.title || 'Unknown');

        const qty = Number(item.quantity ?? item.qty ?? item.count ?? 0) || 0;

        // Use product id as map key when available to avoid merging distinct products with same name.
        const key = pid ? `id:${pid}` : `name:${name}`;
        const existing = productMap.get(key) || { name, qty: 0 };
        existing.qty += qty;
        // ensure name stays readable
        existing.name = existing.name || name;
        productMap.set(key, existing);
      });
    });

    const arr = Array.from(productMap.values()).map(({ name, qty }) => ({ name, qty }));
    arr.sort((a, b) => b.qty - a.qty);
    return arr.slice(0, 8);
  }, [orders, products]);

  // Render or update charts (consolidated)
  useEffect(() => {
    // Revenue line chart (completed orders)
    if (revenueRef.current) {
      if (revenueChart.current) revenueChart.current.destroy();
      const ctx = revenueRef.current.getContext('2d');
      const labels = revenueByDate.map(r => r[0]);
      const data = revenueByDate.map(r => r[1]);
      revenueChart.current = new Chart(ctx, {
        type: 'line',
        data: { labels, datasets: [{ label: 'Revenue', data, borderColor: 'rgba(52,68,169,1)', backgroundColor: 'rgba(52,68,169,0.12)', tension: 0.2 }] },
        options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
      });
    }

    // Status doughnut chart
    if (statusRef.current) {
      if (statusChart.current) statusChart.current.destroy();
      const ctx = statusRef.current.getContext('2d');
      const counts = statusDistribution;
      statusChart.current = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: ['Pending', 'Processing', 'Completed', 'Other'],
          datasets: [{ data: [counts.pending, counts.processing, counts.completed, counts.other], backgroundColor: ['#f59e0b', '#3b82f6', '#10b981', '#9ca3af'] }]
        },
        options: { responsive: true }
      });
    }

    // Top products horizontal bar
    if (topProductsRef.current) {
      if (topProductsChart.current) topProductsChart.current.destroy();
      const ctx = topProductsRef.current.getContext('2d');
      const labels = topProducts.map(p => p.name);
      const data = topProducts.map(p => p.qty);
      topProductsChart.current = new Chart(ctx, {
        type: 'bar',
        data: { labels, datasets: [{ label: 'Units sold', data, backgroundColor: 'rgba(37,99,235,0.88)' }] },
        options: { responsive: true, indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true } } }
      });
    }

    // Orders count trend (all orders by date)
    if (ordersTrendRef.current) {
      if (ordersChart.current) ordersChart.current.destroy();
      const ctx = ordersTrendRef.current.getContext('2d');
      const map = new Map();
      orders.forEach(o => {
        const d = o.created_at ? (new Date(o.created_at)).toISOString().slice(0,10) : 'unknown';
        map.set(d, (map.get(d) || 0) + 1);
      });
      const entries = Array.from(map.entries()).sort((a,b)=>a[0].localeCompare(b[0]));
      const labels = entries.map(e=>e[0]);
      const data = entries.map(e=>e[1]);
      ordersChart.current = new Chart(ctx, { type: 'line', data: { labels, datasets: [{ label: 'Orders', data, borderColor: 'rgba(16,185,129,1)', backgroundColor: 'rgba(16,185,129,0.08)', tension: 0.2 }] }, options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } } });
    }

    // Average order value (AOV) by date
    if (aovRef.current) {
      if (aovChart.current) aovChart.current.destroy();
      const ctx = aovRef.current.getContext('2d');
      const sumMap = new Map();
      const countMap = new Map();
      orders.forEach(o => {
        const d = o.created_at ? (new Date(o.created_at)).toISOString().slice(0,10) : 'unknown';
        const amt = parseFloat(o.total_amount || 0) || 0;
        sumMap.set(d, (sumMap.get(d) || 0) + amt);
        countMap.set(d, (countMap.get(d) || 0) + 1);
      });
      const dates = Array.from(new Set([...sumMap.keys(), ...countMap.keys()])).sort();
      const labels = dates;
      const data = dates.map(d => {
        const sum = sumMap.get(d) || 0;
        const cnt = countMap.get(d) || 0;
        return cnt ? +(sum / cnt).toFixed(2) : 0;
      });
      aovChart.current = new Chart(ctx, { type: 'line', data: { labels, datasets: [{ label: 'Avg Order Value', data, borderColor: 'rgba(59,130,246,1)', backgroundColor: 'rgba(59,130,246,0.06)', tension: 0.2 }] }, options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } } });
    }

    // Stock levels (lowest-stock horizontal bar)
    if (stockRef.current) {
      if (stockChart.current) stockChart.current.destroy();
      const ctx = stockRef.current.getContext('2d');
      const arr = products.slice().filter(p => typeof p.stock === 'number');
      arr.sort((a,b)=>a.stock - b.stock);
      const slice = arr.slice(0, 8);
      const labels = slice.map(p => p.name || p.title || `#${p.id}`);
      const data = slice.map(p => p.stock);
      stockChart.current = new Chart(ctx, { type: 'bar', data: { labels, datasets: [{ label: 'Stock', data, backgroundColor: 'rgba(249,115,22,0.9)' }] }, options: { responsive: true, indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true } } } });
    }

    return () => {
      if (revenueChart.current) { revenueChart.current.destroy(); revenueChart.current = null }
      if (statusChart.current) { statusChart.current.destroy(); statusChart.current = null }
      if (topProductsChart.current) { topProductsChart.current.destroy(); topProductsChart.current = null }
      if (ordersChart.current) { ordersChart.current.destroy(); ordersChart.current = null }
      if (aovChart.current) { aovChart.current.destroy(); aovChart.current = null }
      if (stockChart.current) { stockChart.current.destroy(); stockChart.current = null }
    };
  }, [revenueByDate, statusDistribution, topProducts, orders, products]);

  const formatCurrency = (n) => {
    return `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  if (loading) return <div className="home-loading">Loading dashboard...</div>;
  if (error) return <div className="home-error">Error loading dashboard: {error}</div>;

  return (
    <div className="dashboard-container">
      <h1 className="dashboard-title">Dashboard</h1>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Total Orders</div>
          <div className="kpi-value">{kpis.totalOrders}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Total Products</div>
          <div className="kpi-value">{kpis.totalProducts}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Total Revenue</div>
          <div className="kpi-value">{formatCurrency(kpis.totalRevenue)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Pending Orders</div>
          <div className="kpi-value">{kpis.pendingOrders}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Low-stock Products</div>
          <div className="kpi-value">{kpis.lowStock}</div>
        </div>
      </div>

      <div className="charts-grid">
        <div className="chart-card chart-wide">
          <h3 className="chart-title">Revenue Trend (completed orders)</h3>
          {revenueByDate.length === 0 ? (
            <div className="chart-empty">No revenue data available.</div>
          ) : (
            <canvas ref={revenueRef} height={160} />
          )}
        </div>

        <div className="chart-card">
          <h3 className="chart-title">Orders (count by date)</h3>
          {orders.length === 0 ? (
            <div className="chart-empty">No order data available.</div>
          ) : (
            <canvas ref={ordersTrendRef} height={120} />
          )}
        </div>

        <div className="chart-card">
          <h3 className="chart-title">Avg Order Value (AOV)</h3>
          {orders.length === 0 ? (
            <div className="chart-empty">No order data available.</div>
          ) : (
            <canvas ref={aovRef} height={120} />
          )}
        </div>

        <div className="chart-card">
          <h3 className="chart-title">Order Status</h3>
          {(orders.length === 0) ? (
            <div className="chart-empty">No order data available.</div>
          ) : (
            <canvas ref={statusRef} height={140} />
          )}
        </div>

        <div className="chart-card">
          <h3 className="chart-title">Top Selling Products</h3>
          {topProducts.length === 0 ? (
            <div className="chart-empty">No sales data available.</div>
          ) : (
            <canvas ref={topProductsRef} height={220} />
          )}
        </div>

        <div className="chart-card">
          <h3 className="chart-title">Inventory — Lowest Stock</h3>
          {products.length === 0 ? (
            <div className="chart-empty">No product data available.</div>
          ) : (
            <canvas ref={stockRef} height={220} />
          )}
        </div>
      </div>
    </div>
  )
}

export default Home

