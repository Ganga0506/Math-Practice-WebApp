import { createBrowserRouter, RouterProvider } from 'react-router'

import { AppRoutes } from './app/AppRoutes'
import { Header } from './components/layout/Header'
import './App.css'

const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <div className="app-shell">
        <Header />
        <AppRoutes />
      </div>
    ),
  },
])

function App() {
  return <RouterProvider router={router} />
}

export default App
