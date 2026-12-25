import { Component, type ErrorInfo, type ReactNode } from 'react';
import { resetScrollLockForTests } from '../state/scroll-lock';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '页面渲染出现意外异常',
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Ensure document scroll is never left permanently locked after a crash
    resetScrollLockForTests();
  }

  handleRecover = () => {
    resetScrollLockForTests();
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          background: 'var(--bg-obsidian)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="lg-sheet"
          style={{
            maxWidth: 340,
            width: '100%',
            borderRadius: 22,
            padding: '22px 18px',
            textAlign: 'center',
          }}
        >
          <h2 style={{ fontFamily: "'Noto Serif SC', serif", fontSize: '1.1rem', marginBottom: 8 }}>
            暗房画面遇到临时波动
          </h2>
          <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 16 }}>
            你的原图馆藏完好无损。可轻点下方按钮立即恢复展厅。
          </p>
          <button type="button" className="btn-primary" onClick={this.handleRecover}>
            恢复展厅
          </button>
        </div>
      </div>
    );
  }
}
