import {Component, type ReactNode} from 'react';
import {useLocale} from './locale';

function Fallback() {
  const {t} = useLocale();
  return (
    <div role="alert">
      <p>
        {t(
          'This screen could not open. Saved records were not deleted. Reload to try again.',
        )}
      </p>
      <button className="primary" onClick={() => location.reload()}>
        {t('Reload')}
      </button>
    </div>
  );
}
// A failed download or a rendering error must not leave a blank page.
export default class Boundary extends Component<
  {children: ReactNode},
  {failed: boolean}
> {
  state = {failed: false};
  static getDerivedStateFromError() {
    return {failed: true};
  }
  render() {
    return this.state.failed ? <Fallback /> : this.props.children;
  }
}
