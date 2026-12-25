import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface RouteErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  onReload?: () => void;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
  lastResetKey?: string;
}

/**
 * Prevents lazy-loaded route/chunk failures (e.g., stale browser tab after deployment)
 * from crashing the entire app shell into a blank screen.
 */
export class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  state: RouteErrorBoundaryState = { hasError: false, lastResetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<RouteErrorBoundaryState> {
    return { hasError: true };
  }

  static getDerivedStateFromProps(
    props: RouteErrorBoundaryProps,
    state: RouteErrorBoundaryState,
  ): Partial<RouteErrorBoundaryState> | null {
    if (props.resetKey !== state.lastResetKey) {
      return { hasError: false, lastResetKey: props.resetKey };
    }
    return null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[RouteErrorBoundary] Route render or chunk load failed:', error, info.componentStack);
  }

  private handleReload = () => {
    if (this.props.onReload) {
      this.props.onReload();
      return;
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <section
          role="alert"
          className="mx-auto my-8 max-w-xl space-y-4 rounded-xl border border-amber-200 bg-amber-50 p-6 text-left text-zinc-900"
        >
          <h2 className="m-0! text-lg! font-bold! text-zinc-950!">
            Không thể tải nội dung trang
          </h2>
          <p className="text-sm text-zinc-700">
            Phiên bản ứng dụng có thể vừa được cập nhật hoặc kết nối mạng bị gián đoạn. Vui lòng tải lại trang để tiếp tục.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              className="rounded-lg bg-zinc-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-zinc-800"
            >
              Tải lại trang
            </button>
            <Link
              to="/"
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-900 transition hover:bg-zinc-100"
            >
              Về trang chủ
            </Link>
          </div>
        </section>
      );
    }

    return this.props.children;
  }
}
