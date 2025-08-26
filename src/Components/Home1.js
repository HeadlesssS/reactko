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

    const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);


  const chartRef = useRef(null);
  const lineRef = useRef(null);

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



useEffect(() => {
  if (!orders.length || !lineRef.current) return;
  const pdx = lineRef.current.getContext('2d');
  let lineInstance = new Chart(pdx, {
    type: 'line',
    data: {
      labels: orders.map(order => order.created_at),
      datasets: [{
        label: 'Price earned',
        data: orders.map(order => order.total_amount),
        fill: false,
        borderColor: 'rgba(52, 68, 169, 1)',
        tension: 0.1
      }]
    },
  });
  return () => {
    lineInstance.destroy();
  };
}, [orders]);

  useEffect(() => {
    if (!products.length || !chartRef.current) return;
    const ctx = chartRef.current.getContext('2d');
    let chartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: products.map(product => product.name || product.title || product.id),
        datasets: [{
          label: 'Stocks',
          data: products.map(product => product.stock),
          backgroundColor: 'rgba(37, 99, 235, 0.5)',
          borderColor: 'rgba(37, 99, 235, 1)',
          borderWidth: 1
        }]
      },
      options: {
        responsive: true,
        plugins: {
          legend: { display: true },
        },
        scales: {
          y: { beginAtZero: true }
        }
      }
    });
    return () => {
      chartInstance.destroy();
    };
  }, [products]);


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
        const pid = item.product || item.product_id || item.productId || item.id || item.product_id;
        const qty = parseInt(item.quantity || item.qty || item.count || 0) || 0;
        const name = item.name || item.title || idToName[pid] || (`#${pid}`);
        const key = name;
        productMap.set(key, (productMap.get(key) || 0) + qty);
      });
    });

    const arr = Array.from(productMap.entries()).map(([name, qty]) => ({ name, qty }));
    arr.sort((a, b) => b.qty - a.qty);
    return arr.slice(0, 8);
  }, [orders, products]);

  // Render or update charts
  useEffect(() => {
    // Revenue line chart
    if (revenueRef.current) {
      if (revenueChart.current) revenueChart.current.destroy();
      const ctx = revenueRef.current.getContext('2d');
      const labels = revenueByDate.map(r => r[0]);
      const data = revenueByDate.map(r => r[1]);
      revenueChart.current = new Chart(ctx, {
        type: 'line',
        data: { labels, datasets: [{ label: 'Revenue', data, borderColor: 'rgba(52,68,169,1)', backgroundColor: 'rgba(52,68,169,0.1)', tension: 0.2 }] },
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

    // Top products bar
    if (topProductsRef.current) {
      if (topProductsChart.current) topProductsChart.current.destroy();
      const ctx = topProductsRef.current.getContext('2d');
      const labels = topProducts.map(p => p.name);
      const data = topProducts.map(p => p.qty);
      topProductsChart.current = new Chart(ctx, {
        type: 'bar',
        data: { labels, datasets: [{ label: 'Units sold', data, backgroundColor: 'rgba(37,99,235,0.6)' }] },
        options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
      });
    }

    return () => {
      if (revenueChart.current) { revenueChart.current.destroy(); revenueChart.current = null }
      if (statusChart.current) { statusChart.current.destroy(); statusChart.current = null }
      if (topProductsChart.current) { topProductsChart.current.destroy(); topProductsChart.current = null }
    };
  }, [revenueByDate, statusDistribution, topProducts]);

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
        <div className="chart-card">
          <h3 className="chart-title">Revenue Trend (completed orders)</h3>
          {revenueByDate.length === 0 ? (
            <div className="chart-empty">No revenue data available.</div>
          ) : (
            <canvas ref={revenueRef} height={160} />
          )}
        </div>

        <div className="chart-card">
          <h3 className="chart-title">Order Status Distribution</h3>
          {(orders.length === 0) ? (
            <div className="chart-empty">No order data available.</div>
          ) : (
            <canvas ref={statusRef} height={160} />
          )}
        </div>

        <div className="chart-card chart-wide">
          <h3 className="chart-title">Top Selling Products</h3>
          {topProducts.length === 0 ? (
            <div className="chart-empty">No sales data available.</div>
          ) : (
            <canvas ref={topProductsRef} height={160} />
          )}
        </div>

        <div style={{ maxWidth: 800 }}>
        <h1>Products In Stock</h1>
        {products.length === 0 ? (
          <div style={{color: '#888', textAlign: 'center', margin: '2rem 0'}}>No product data to display.</div>
        ) : (
          <canvas ref={chartRef} id="myChart" height={200} style={{ background: '#fff', borderRadius: 8, boxShadow: '0 2px 8px #0001', display: 'block' }}></canvas>
        )}
        </div>
        <div>
        <h1>Earning through orders by date</h1>
        {orders.length === 0 ? (
          <div style={{color: '#888', textAlign: 'center', margin: '2rem 0'}}>No order data to display.</div>
        ) : (
          <canvas ref={lineRef} id="ordersChart" height={200} style={{ background: '#fff', borderRadius: 8, boxShadow: '0 2px 8px #0001', display: 'block', marginTop: 32 }}></canvas>
        )}
      </div>
      </div>
    </div>
  )
}

export default Home

